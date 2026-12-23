import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { desc, eq, inArray } from 'drizzle-orm';
import { validateListingCreation, type ListingCreationInput, type SellerContext } from '../../domain/listings/rules';
import type { AppDb } from '../db/connection';
import { syncListingFts } from '../db/connection';
import { listingPhotos, listingVariants, listings, users } from '../db/schema';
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
