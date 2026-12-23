import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { desc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import {
  CATEGORY_SPECS,
  CONDITION_META,
  isAllowedCategory,
  validateListingCreation,
  type ListingCreationInput,
  type ModerationStatus,
  type SellerContext,
} from '../../domain/listings/rules';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import { calculateProceeds, validateMerchantDiscount } from '../../domain/pricing/fees';
import { normalizeArabicSearch } from '../../shared/arabic/normalize';
import type { updateListingSchema } from '../../shared/contracts/api';
import type { AppDb } from '../db/connection';
import { syncListingFts } from '../db/connection';
import {
  listingPhotos,
  listingReports,
  listingVariants,
  listings,
  moderationLogs,
  users,
} from '../db/schema';
import { getPublicListingById } from './listing-search';
import { archiveExpiredListings, expireStaleHolds, getVariantAvailability } from './inventory-service';

export interface ListingServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

class RollbackListingError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409,
    public readonly errors: string[],
  ) {
    super(errors[0] ?? 'Listing creation aborted');
  }
}

export function createSellerListing(
  deps: ListingServiceDeps,
  userId: string,
  input: ListingCreationInput,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const listingId = `lst_${crypto.randomUUID()}`;
  const uniquePhotoIds = [...new Set(input.photoIds)];

  const runTx = deps.sqlite.transaction(() => {
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) {
      throw new RollbackListingError(404, ['المستخدم غير موجود.']);
    }

    const userListings = deps.db
      .select({
        sellerChannel: listings.sellerChannel,
        moderationStatus: listings.moderationStatus,
      })
      .from(listings)
      .where(eq(listings.sellerId, user.id))
      .all();

    const approvedPersonalListingsCount = userListings.filter(
      (r) =>
        r.sellerChannel === 'personal' &&
        (r.moderationStatus === 'active' || r.moderationStatus === 'archived'),
    ).length;

    const approvedMerchantListingsCount = userListings.filter(
      (r) =>
        r.sellerChannel === 'merchant' &&
        (r.moderationStatus === 'active' || r.moderationStatus === 'archived'),
    ).length;

    const sellerContext: SellerContext = {
      userId: user.id,
      phoneVerified: user.phoneVerified,
      isAdultConfirmed: user.isAdultConfirmed,
      isApprovedMerchant: user.isApprovedMerchant,
      isFlagged: user.isFlagged,
      approvedPersonalListingsCount,
      approvedMerchantListingsCount,
    };

    const validation = validateListingCreation(input, sellerContext, now);
    if (!validation.ok) {
      throw new RollbackListingError(400, validation.errors);
    }

    const uploadedPhotos = deps.db
      .select()
      .from(listingPhotos)
      .where(inArray(listingPhotos.id, uniquePhotoIds))
      .all();

    if (uploadedPhotos.length !== uniquePhotoIds.length) {
      throw new RollbackListingError(400, ['إحدى الصور المحددة غير موجودة.']);
    }

    for (const photo of uploadedPhotos) {
      if (photo.uploaderId !== user.id || photo.listingId !== null) {
        throw new RollbackListingError(400, ['لا يمكن استخدام صورة تابعة لمستخدم آخر أو لإعلان سابق.']);
      }
    }

    const { plan } = validation;
    const variantsToInsert =
      input.variants && input.variants.length > 0
        ? input.variants.map((v) => ({
            id: `var_${crypto.randomUUID()}`,
            listingId,
            sizeLabel: v.sizeLabel,
            colorAr: v.colorAr,
            physicalStock: v.physicalStock,
            variantPriceAgorot:
              plan.listingType === 'donation' ? 0 : (v.variantPriceAgorot ?? input.priceAgorot),
            isInspected: false,
            createdAt: nowIso,
          }))
        : [
            {
              id: `var_${crypto.randomUUID()}`,
              listingId,
              sizeLabel: input.sizeLabel,
              colorAr: input.colorAr,
              physicalStock: 1,
              variantPriceAgorot: plan.listingType === 'donation' ? 0 : input.priceAgorot,
              isInspected: false,
              createdAt: nowIso,
            },
          ];

    deps.db
      .insert(listings)
      .values({
        id: listingId,
        sellerId: user.id,
        sellerChannel: plan.sellerChannel,
        editorMode: input.editorMode,
        listingType: plan.listingType,
        serviceMode: plan.serviceMode,
        category: input.category,
        titleAr: input.titleAr,
        descriptionAr: input.descriptionAr,
        brand: input.brand ?? null,
        colorAr: input.colorAr,
        sizeLabel: input.sizeLabel,
        sizeType: input.sizeType,
        condition: input.condition,
        isSealed: Boolean(input.isSealed),
        noKnownDefects: input.noKnownDefects,
        defectsJson: JSON.stringify(input.defects),
        defectDetails: input.defectDetails ?? null,
        measurementsJson: JSON.stringify(input.measurements),
        priceAgorot: plan.listingType === 'donation' ? 0 : input.priceAgorot,
        regularPriceAgorot: input.regularPriceAgorot ?? null,
        discountPct: plan.discountPct,
        estimatedValueAgorot: input.estimatedValueAgorot ?? null,
        privateMinPriceAgorot: input.privateMinPriceAgorot ?? null,
        feeRateBps: plan.proceeds.feeRateBps,
        expectedFeeAgorot: plan.proceeds.feeAgorot,
        expectedProceedsAgorot: plan.proceeds.netProceedsBeforeInboundAgorot,
        isNegotiable: input.isNegotiable,
        fulfillmentOptionsJson: JSON.stringify(input.fulfillmentOptions),
        area: input.area,
        moderationStatus: plan.moderationStatus,
        archiveReason: null,
        managedIntakeAt: null,
        moderationNote: null,
        isInspected: false,
        hasCatalogPhoto: Boolean(input.hasCatalogPhoto),
        normalizedText: plan.normalizedSearchText,
        expiresAt: plan.expiresAtIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    deps.db.insert(listingVariants).values(variantsToInsert).run();

    const assignPhotoStmt = deps.sqlite.prepare(
      `UPDATE listing_photos
       SET listing_id = ?, sort_order = ?
       WHERE id = ? AND uploader_id = ? AND listing_id IS NULL`,
    );
    uniquePhotoIds.forEach((photoId, idx) => {
      const updated = assignPhotoStmt.run(listingId, idx, photoId, user.id);
      if (updated.changes !== 1) {
        throw new RollbackListingError(400, ['تعذر ربط إحدى الصور بالإعلان لأنها مستخدمة أو غير مصرح بها.']);
      }
    });

    syncListingFts(deps.sqlite, listingId, plan.normalizedSearchText);

    return {
      userRole: user.role,
      userId: user.id,
      plan,
    };
  });

  let outcome;
  try {
    outcome = runTx.immediate();
  } catch (err) {
    if (err instanceof RollbackListingError) {
      return { ok: false as const, status: err.status, errors: err.errors };
    }
    throw err;
  }

  const listing = getPublicListingById(
    deps.sqlite,
    listingId,
    { userId: outcome.userId, role: outcome.userRole },
    now,
  );

  return {
    ok: true as const,
    listing: listing!,
    moderationStatus: outcome.plan.moderationStatus,
    pricingSummary: {
      feeRateBps: outcome.plan.proceeds.feeRateBps,
      feeAgorot: outcome.plan.proceeds.feeAgorot,
      expectedProceedsAgorot: outcome.plan.proceeds.netProceedsBeforeInboundAgorot,
      discountPct: outcome.plan.discountPct,
      expiryDays: outcome.plan.expiryDays,
    },
  };
}

export function listSellerOwnListings(deps: ListingServiceDeps, userId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  expireStaleHolds(deps.sqlite, nowIso);
  archiveExpiredListings(deps.sqlite, nowIso);

  const rows = deps.db
    .select()
    .from(listings)
    .where(eq(listings.sellerId, userId))
    .orderBy(desc(listings.createdAt))
    .all();

  if (rows.length === 0) return [];
  const listingIds = rows.map((r) => r.id);
  const photos = deps.db
    .select()
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, listingIds))
    .all();
  const variants = deps.db
    .select()
    .from(listingVariants)
    .where(inArray(listingVariants.listingId, listingIds))
    .all();

  const photoMap = new Map<string, typeof photos>();
  for (const p of photos) {
    if (!p.listingId) continue;
    const arr = photoMap.get(p.listingId) ?? [];
    arr.push(p);
    photoMap.set(p.listingId, arr);
  }

  const variantMap = new Map<
    string,
    Array<{
      id: string;
      sizeLabel: string;
      colorAr: string;
      physicalStock: number;
      activeReservedQty: number;
      availableStock: number;
      variantPriceAgorot: number | null;
      isInspected: boolean;
    }>
  >();
  for (const v of variants) {
    const avail = getVariantAvailability(deps.sqlite, v.id, nowIso);
    const arr = variantMap.get(v.listingId) ?? [];
    arr.push({
      id: v.id,
      sizeLabel: v.sizeLabel,
      colorAr: v.colorAr,
      physicalStock: v.physicalStock,
      activeReservedQty: avail?.activeReservedQty ?? 0,
      availableStock: avail?.availableStock ?? v.physicalStock,
      variantPriceAgorot: v.variantPriceAgorot,
      isInspected: v.isInspected,
    });
    variantMap.set(v.listingId, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    sellerChannel: r.sellerChannel,
    editorMode: r.editorMode,
    listingType: r.listingType,
    serviceMode: r.serviceMode,
    category: r.category,
    titleAr: r.titleAr,
    priceAgorot: r.priceAgorot,
    regularPriceAgorot: r.regularPriceAgorot,
    discountPct: r.discountPct,
    feeRateBps: r.feeRateBps,
    expectedFeeAgorot: r.expectedFeeAgorot,
    expectedProceedsAgorot: r.expectedProceedsAgorot,
    privateMinPriceAgorot: r.privateMinPriceAgorot,
    moderationStatus: r.moderationStatus,
    archiveReason: r.archiveReason,
    managedIntakeAt: r.managedIntakeAt,
    moderationNote: r.moderationNote,
    isInspected: r.isInspected,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
    thumbUrl: photoMap.get(r.id)?.[0] ? `/uploads/${photoMap.get(r.id)![0]!.thumbKey}` : null,
    variants: variantMap.get(r.id) ?? [],
  }));
}

export function submitMerchantApplication(
  deps: ListingServiceDeps,
  userId: string,
  params: { shopName: string; area: string; proofNote: string },
) {
  if (!inspectChatMessage(params.shopName).allowed || !inspectChatMessage(params.area).allowed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في اسم المحل أو المنطقة.',
    };
  }

  const user = deps.db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) {
    return { ok: false as const, status: 404 as const, error: 'المستخدم غير موجود.' };
  }

  deps.db
    .update(users)
    .set({
      shopName: params.shopName,
      area: params.area,
      merchantProofNote: params.proofNote,
      merchantApplicationStatus: user.isApprovedMerchant ? 'approved' : 'pending',
    })
    .where(eq(users.id, user.id))
    .run();

  return {
    ok: true as const,
    status: user.isApprovedMerchant ? ('approved' as const) : ('pending' as const),
  };
}

export function moderateListing(
  deps: ListingServiceDeps,
  params: {
    listingId: string;
    reviewerId: string;
    decision: 'approve' | 'reject';
    note?: string;
    markInspected?: boolean;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const runTx = deps.sqlite.transaction(() => {
    const row = deps.db.select().from(listings).where(eq(listings.id, params.listingId)).get();
    if (!row) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }

    if (row.serviceMode === 'managed' && params.decision === 'approve' && !row.managedIntakeAt) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'إعلانات خدمة خلّيها علينا تتطلب تسجيل الاستلام والفحص المخصص قبل التفعيل.',
      };
    }

    const nextStatus: ModerationStatus = params.decision === 'approve' ? 'active' : 'rejected';

    deps.db
      .update(listings)
      .set({
        moderationStatus: nextStatus,
        archiveReason: nextStatus === 'active' ? null : row.archiveReason,
        moderationNote: params.note ?? null,
        isInspected: params.markInspected ? true : row.isInspected,
        updatedAt: nowIso,
      })
      .where(eq(listings.id, row.id))
      .run();

    if (params.markInspected) {
      deps.db
        .update(listingVariants)
        .set({ isInspected: true })
        .where(eq(listingVariants.listingId, row.id))
        .run();
    }

    deps.db
      .insert(moderationLogs)
      .values({
        id: `mod_${crypto.randomUUID()}`,
        listingId: row.id,
        reviewerId: params.reviewerId,
        decision: params.decision,
        note: params.note ?? null,
        createdAt: nowIso,
      })
      .run();

    return { ok: true as const, moderationStatus: nextStatus };
  });

  return runTx.immediate();
}

export function decideMerchantApplication(
  deps: ListingServiceDeps,
  params: { targetUserId: string; decision: 'approve' | 'reject' },
) {
  const user = deps.db.select().from(users).where(eq(users.id, params.targetUserId)).get();
  if (!user) {
    return { ok: false as const, status: 404 as const, error: 'المستخدم غير موجود.' };
  }

  deps.db
    .update(users)
    .set({
      isApprovedMerchant: params.decision === 'approve',
      merchantApplicationStatus: params.decision === 'approve' ? 'approved' : 'rejected',
    })
    .where(eq(users.id, user.id))
    .run();

  return { ok: true as const, isApprovedMerchant: params.decision === 'approve' };
}

export function createListingReport(
  deps: ListingServiceDeps,
  params: { listingId: string; reporterId: string; reason: string; details: string },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const listing = deps.db
    .select({ id: listings.id, moderationStatus: listings.moderationStatus, expiresAt: listings.expiresAt })
    .from(listings)
    .where(eq(listings.id, params.listingId))
    .get();
  if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
    return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
  }

  const reportId = `rep_${crypto.randomUUID()}`;
  deps.db
    .insert(listingReports)
    .values({
      id: reportId,
      listingId: listing.id,
      reporterId: params.reporterId,
      reason: params.reason,
      details: params.details,
      status: 'open',
      createdAt: nowIso,
    })
    .run();

  return { ok: true as const, reportId };
}

export function resolveListingReport(
  deps: ListingServiceDeps,
  params: {
    reportId: string;
    reviewerId: string;
    resolution: 'dismissed' | 'action_taken';
    note: string;
    archiveListing?: boolean;
    flagSeller?: boolean;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const runTx = deps.sqlite.transaction(() => {
    const report = deps.db
      .select()
      .from(listingReports)
      .where(eq(listingReports.id, params.reportId))
      .get();
    if (!report) {
      return { ok: false as const, status: 404 as const, error: 'البلاغ غير موجود.' };
    }
    if (report.status !== 'open') {
      return { ok: false as const, status: 409 as const, error: 'تمت معالجة هذا البلاغ مسبقاً.' };
    }

    deps.db
      .update(listingReports)
      .set({
        status: params.resolution,
        resolutionNote: params.note,
        resolvedById: params.reviewerId,
        resolvedAt: nowIso,
      })
      .where(eq(listingReports.id, report.id))
      .run();

    if (params.archiveListing || params.flagSeller) {
      const listing = deps.db
        .select({ id: listings.id, sellerId: listings.sellerId })
        .from(listings)
        .where(eq(listings.id, report.listingId))
        .get();

      if (listing && params.archiveListing) {
        deps.db
          .update(listings)
          .set({
            moderationStatus: 'archived',
            archiveReason: 'admin_report',
            moderationNote: params.note,
            updatedAt: nowIso,
          })
          .where(eq(listings.id, listing.id))
          .run();
      }
      if (listing && params.flagSeller) {
        deps.db
          .update(users)
          .set({ isFlagged: true })
          .where(eq(users.id, listing.sellerId))
          .run();
      }
    }

    return { ok: true as const };
  });

  return runTx.immediate();
}

export type UpdateListingInput = z.infer<typeof updateListingSchema>;

function hasActiveListingReservation(
  sqlite: Database.Database,
  listingId: string,
  nowIso: string,
): boolean {
  const invRes = sqlite
    .prepare(
      `SELECT 1 FROM inventory_reservations
       WHERE listing_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`,
    )
    .get(listingId, nowIso);
  if (invRes) return true;
  const donRes = sqlite
    .prepare(
      `SELECT 1 FROM donation_requests
       WHERE listing_id = ? AND status = 'selected'
       LIMIT 1`,
    )
    .get(listingId);
  return Boolean(donRes);
}

export function updateSellerListing(
  deps: ListingServiceDeps,
  userId: string,
  listingId: string,
  input: UpdateListingInput,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const runTx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
    archiveExpiredListings(deps.sqlite, nowIso);

    const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
    if (!listing) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }
    if (listing.sellerId !== userId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تعديل هذا الإعلان.' };
    }
    if (listing.moderationStatus !== 'pending_review' && listing.moderationStatus !== 'active') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'يمكن تعديل الإعلانات النشطة أو التي بانتظار المراجعة فقط.',
      };
    }
    if (hasActiveListingReservation(deps.sqlite, listing.id, nowIso)) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يمكن تعديل الإعلان أثناء وجود حجز أو طلب نشط عليه.',
      };
    }

    const nextTitleAr = input.titleAr ?? listing.titleAr;
    const nextDescriptionAr = input.descriptionAr ?? listing.descriptionAr;
    const nextBrand = input.brand !== undefined ? (input.brand?.trim() || null) : listing.brand;
    const nextColorAr = input.colorAr ?? listing.colorAr;
    const nextSizeLabel = input.sizeLabel ?? listing.sizeLabel;
    const nextCondition = input.condition ?? listing.condition;
    const nextDefectDetails =
      input.flawSummaryAr !== undefined
        ? (input.flawSummaryAr?.trim() || null)
        : listing.defectDetails;
    const nextFulfillmentJson = input.fulfillmentOptions
      ? JSON.stringify(input.fulfillmentOptions)
      : listing.fulfillmentOptionsJson;

    const textChecks: Array<{ labelAr: string; value: string | null }> = [
      { labelAr: 'العنوان', value: nextTitleAr },
      { labelAr: 'الوصف', value: nextDescriptionAr },
      { labelAr: 'العلامة التجارية', value: nextBrand },
      { labelAr: 'ملخص العيوب', value: nextDefectDetails },
      { labelAr: 'اللون', value: nextColorAr },
      { labelAr: 'المقاس', value: nextSizeLabel },
    ];
    for (const check of textChecks) {
      if (check.value && check.value.trim() && !inspectChatMessage(check.value).allowed) {
        return {
          ok: false as const,
          status: 400 as const,
          error: `لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في حقل (${check.labelAr}).`,
        };
      }
    }

    const variants = deps.db
      .select()
      .from(listingVariants)
      .where(eq(listingVariants.listingId, listing.id))
      .all();

    if (input.physicalStock !== undefined && variants.length !== 1) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'لا يمكن تعديل المخزون الإجمالي لإعلان يحتوي على أكثر من مقاس واحد.',
      };
    }

    let nextPriceAgorot = listing.priceAgorot;
    let nextRegularPriceAgorot = listing.regularPriceAgorot;
    let nextDiscountPct = listing.discountPct;
    let nextFeeRateBps = listing.feeRateBps;
    let nextExpectedFeeAgorot = listing.expectedFeeAgorot;
    let nextExpectedProceedsAgorot = listing.expectedProceedsAgorot;

    if (listing.listingType === 'donation') {
      if (input.priceAgorot !== undefined || (input.originalPriceAgorot !== undefined && input.originalPriceAgorot !== null)) {
        return {
          ok: false as const,
          status: 400 as const,
          error: 'التبرع مجاني دائماً ولا يمكن إضافة سعر له.',
        };
      }
    } else {
      nextPriceAgorot = input.priceAgorot ?? listing.priceAgorot;
      nextRegularPriceAgorot =
        input.originalPriceAgorot !== undefined ? input.originalPriceAgorot : listing.regularPriceAgorot;

      if (listing.sellerChannel === 'merchant') {
        if (nextRegularPriceAgorot == null) {
          return {
            ok: false as const,
            status: 400 as const,
            error: 'عروض المحلات تتطلب إدخال السعر الأصلي للتحقق من خصم 15% على الأقل.',
          };
        }
        const discountCheck = validateMerchantDiscount(nextRegularPriceAgorot, nextPriceAgorot);
        if (!discountCheck.valid) {
          return {
            ok: false as const,
            status: 400 as const,
            error: discountCheck.error ?? 'نسبة الخصم أقل من الحد المطلوب لعروض المحلات (15%).',
          };
        }
        nextDiscountPct = discountCheck.discountPct;
      } else {
        nextDiscountPct = null;
      }

      const proceeds = calculateProceeds({
        listingType: listing.listingType,
        serviceMode: listing.serviceMode,
        salePriceAgorot: nextPriceAgorot,
        estimatedValueAgorot: listing.estimatedValueAgorot,
      });
      if (!proceeds.valid) {
        return {
          ok: false as const,
          status: 400 as const,
          error: proceeds.error ?? 'بيانات السعر غير صالحة.',
        };
      }
      nextFeeRateBps = proceeds.feeRateBps;
      nextExpectedFeeAgorot = proceeds.feeAgorot;
      nextExpectedProceedsAgorot = proceeds.netProceedsBeforeInboundAgorot;
    }

    const conditionMeta = CONDITION_META[nextCondition as keyof typeof CONDITION_META];
    const categoryKeywords = isAllowedCategory(listing.category)
      ? CATEGORY_SPECS[listing.category].searchKeywords.join(' ')
      : '';
    const variantParts = variants.flatMap((v) => [
      variants.length === 1 && input.sizeLabel !== undefined ? nextSizeLabel : v.sizeLabel,
      variants.length === 1 && input.colorAr !== undefined ? nextColorAr : v.colorAr,
    ]);
    const nextNormalizedText = normalizeArabicSearch(
      [
        nextTitleAr,
        nextDescriptionAr,
        nextBrand ?? '',
        nextColorAr,
        nextSizeLabel,
        ...variantParts,
        listing.area,
        conditionMeta?.ar ?? '',
        categoryKeywords,
      ].join(' '),
    );

    if (variants.length === 1) {
      const onlyVariant = variants[0]!;
      deps.db
        .update(listingVariants)
        .set({
          sizeLabel: nextSizeLabel,
          colorAr: nextColorAr,
          physicalStock: input.physicalStock ?? onlyVariant.physicalStock,
          variantPriceAgorot: listing.listingType === 'donation' ? 0 : nextPriceAgorot,
        })
        .where(eq(listingVariants.id, onlyVariant.id))
        .run();
    } else if (nextPriceAgorot !== listing.priceAgorot && listing.listingType === 'sale') {
      for (const v of variants) {
        if (v.variantPriceAgorot === null || v.variantPriceAgorot === listing.priceAgorot) {
          deps.db
            .update(listingVariants)
            .set({ variantPriceAgorot: nextPriceAgorot })
            .where(eq(listingVariants.id, v.id))
            .run();
        }
      }
    }

    // Keep active moderation_status so trg_notif_favorite_price_drop fires immediately on price drops.
    deps.db
      .update(listings)
      .set({
        titleAr: nextTitleAr,
        descriptionAr: nextDescriptionAr,
        brand: nextBrand,
        colorAr: nextColorAr,
        sizeLabel: nextSizeLabel,
        condition: nextCondition,
        defectDetails: nextDefectDetails,
        fulfillmentOptionsJson: nextFulfillmentJson,
        priceAgorot: nextPriceAgorot,
        regularPriceAgorot: nextRegularPriceAgorot,
        discountPct: nextDiscountPct,
        feeRateBps: nextFeeRateBps,
        expectedFeeAgorot: nextExpectedFeeAgorot,
        expectedProceedsAgorot: nextExpectedProceedsAgorot,
        normalizedText: nextNormalizedText,
        updatedAt: nowIso,
      })
      .where(eq(listings.id, listing.id))
      .run();

    syncListingFts(deps.sqlite, listing.id, nextNormalizedText);

    const user = deps.db.select({ role: users.role }).from(users).where(eq(users.id, userId)).get();
    return {
      ok: true as const,
      role: user?.role ?? 'user',
    };
  });

  const outcome = runTx.immediate();
  if (!outcome.ok) return outcome;

  const updated = getPublicListingById(
    deps.sqlite,
    listingId,
    { userId, role: outcome.role },
    now,
  );
  return { ok: true as const, listing: updated! };
}

export function archiveSellerListing(
  deps: ListingServiceDeps,
  userId: string,
  listingId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const runTx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
    const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
    if (!listing) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }
    if (listing.sellerId !== userId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية إيقاف هذا الإعلان.' };
    }
    if (hasActiveListingReservation(deps.sqlite, listing.id, nowIso)) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يمكن سحب الإعلان أثناء وجود حجز أو طلب نشط عليه.',
      };
    }

    deps.db
      .update(listings)
      .set({
        moderationStatus: 'archived',
        archiveReason: 'seller_withdrawn',
        updatedAt: nowIso,
      })
      .where(eq(listings.id, listing.id))
      .run();

    return {
      ok: true as const,
      moderationStatus: 'archived' as const,
      archiveReason: 'seller_withdrawn' as const,
    };
  });

  return runTx.immediate();
}
