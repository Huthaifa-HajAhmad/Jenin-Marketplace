import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { CATEGORY_SPECS, CONDITION_META, determineInitialModerationStatus, isAllowedCategory } from '../../domain/listings/rules';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import { calculateProceeds, validateMerchantDiscount } from '../../domain/pricing/fees';
import { normalizeArabicSearch } from '../../shared/arabic/normalize';
import type { updateListingSchema } from '../../shared/contracts/api';
import { syncListingFts } from '../db/connection';
import { listingVariants, listings, users } from '../db/schema';
import { getPublicListingById } from './listing-search';
import { archiveExpiredListings, expireStaleHolds } from './inventory-service';
import { countApprovedListings } from './listing-trust';

import type { ListingServiceDeps } from './listing-create';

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

/**
 * Staff approved one description of one item. When the seller changes it, the same rule as for a new
 * listing decides whether staff must look again: only trusted sellers stay on sale without a review.
 */
function statusAfterNewDescription(deps: ListingServiceDeps, listing: typeof listings.$inferSelect) {
  const seller = deps.db.select({ isFlagged: users.isFlagged }).from(users).where(eq(users.id, listing.sellerId)).get()!;
  return listing.moderationStatus === 'pending_review' ? 'pending_review' : determineInitialModerationStatus({
    sellerChannel: listing.sellerChannel,
    serviceMode: listing.serviceMode,
    isFlagged: seller.isFlagged,
    ...countApprovedListings(deps.sqlite, listing.sellerId),
  });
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
    const nextNoKnownDefects = input.noKnownDefects !== undefined ? input.noKnownDefects : listing.noKnownDefects;
    const nextDefectsJson = nextNoKnownDefects
      ? '[]'
      : input.defects !== undefined
        ? JSON.stringify(input.defects)
        : listing.defectsJson;
    if (!nextNoKnownDefects && JSON.parse(nextDefectsJson).length === 0) {
      return { ok: false as const, status: 400 as const, error: 'اختر نوع العيب عند اختيار وجود عيوب.' };
    }
    const nextMeasurementsJson =
      input.measurements !== undefined ? JSON.stringify(input.measurements) : listing.measurementsJson;
    if (input.measurements !== undefined && isAllowedCategory(listing.category)) {
      for (const value of Object.values(input.measurements)) {
        if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
          return { ok: false as const, status: 400 as const, error: 'القياسات المطلوبة بالسنتيمتر ناقصة أو غير صالحة.' };
        }
      }
      if (listing.serviceMode !== 'managed' || Boolean(listing.managedIntakeAt)) {
        const spec = CATEGORY_SPECS[listing.category];
        for (const key of spec.requiredMeasurements) {
          const value = input.measurements[key];
          if (value === undefined || !Number.isFinite(value) || value <= 0) {
            return { ok: false as const, status: 400 as const, error: 'القياسات المطلوبة بالسنتيمتر ناقصة أو غير صالحة.' };
          }
        }
      }
    }
    const nextDefectDetails =
      input.flawSummaryAr !== undefined
        ? (input.flawSummaryAr?.trim() || null)
        : listing.defectDetails;
    const nextFulfillmentJson = input.fulfillmentOptions
      ? JSON.stringify(input.fulfillmentOptions)
      : listing.fulfillmentOptionsJson;

    const hasNewDescription =
      nextTitleAr !== listing.titleAr || nextDescriptionAr !== listing.descriptionAr || nextBrand !== listing.brand ||
      nextColorAr !== listing.colorAr || nextSizeLabel !== listing.sizeLabel || nextCondition !== listing.condition ||
      nextDefectDetails !== listing.defectDetails || nextNoKnownDefects !== listing.noKnownDefects ||
      nextDefectsJson !== listing.defectsJson || nextMeasurementsJson !== listing.measurementsJson;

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

    // Staff inspected the item as it was described before.
    if (hasNewDescription) {
      deps.db.update(listingVariants).set({ isInspected: false }).where(eq(listingVariants.listingId, listing.id)).run();
    }

    // A new price or stock keeps the listing active, so trg_notif_favorite_price_drop fires at once on a lower price.
    deps.db
      .update(listings)
      .set({
        titleAr: nextTitleAr,
        descriptionAr: nextDescriptionAr,
        brand: nextBrand,
        colorAr: nextColorAr,
        sizeLabel: nextSizeLabel,
        condition: nextCondition,
        noKnownDefects: nextNoKnownDefects,
        defectsJson: nextDefectsJson,
        defectDetails: nextDefectDetails,
        measurementsJson: nextMeasurementsJson,
        fulfillmentOptionsJson: nextFulfillmentJson,
        priceAgorot: nextPriceAgorot,
        regularPriceAgorot: nextRegularPriceAgorot,
        discountPct: nextDiscountPct,
        feeRateBps: nextFeeRateBps,
        expectedFeeAgorot: nextExpectedFeeAgorot,
        expectedProceedsAgorot: nextExpectedProceedsAgorot,
        normalizedText: nextNormalizedText,
        moderationStatus: hasNewDescription ? statusAfterNewDescription(deps, listing) : listing.moderationStatus,
        isInspected: listing.isInspected && !hasNewDescription,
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
