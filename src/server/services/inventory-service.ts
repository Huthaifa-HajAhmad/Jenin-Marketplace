import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import {
  canRecordOutsideSale,
  computeAvailableStock,
} from '../../domain/inventory/rules';
import { computeListingExpiryDays } from '../../domain/listings/rules';
import type { ListingType, SellerChannel } from '../../domain/pricing/fees';
import type { AppDb } from '../db/connection';
import { listingVariants, listings } from '../db/schema';

export interface VariantAvailability {
  variantId: string;
  listingId: string;
  physicalStock: number;
  activeReservedQty: number;
  availableStock: number;
  inspectionHolderUserId: string | null;
}

/**
 * Marks expired checkout holds and inspection decision windows as expired
 * without mutating physicalStock. Must be called inside BEGIN IMMEDIATE before
 * stock checks so a delayed background job never extends an expired hold.
 */
export function expireStaleHolds(sqlite: Database.Database, nowIso: string): void {
  const expiredRes = sqlite
    .prepare(
      `SELECT id, kind, inspection_id, checkout_session_id
       FROM inventory_reservations
       WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?`,
    )
    .all(nowIso) as Array<{
      id: string;
      kind: string;
      inspection_id: string | null;
      checkout_session_id: string | null;
    }>;

  if (expiredRes.length > 0) {
    sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET status = 'expired', updated_at = ?
         WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?`,
      )
      .run(nowIso, nowIso);
  }

  sqlite
    .prepare(
      `UPDATE checkout_sessions
       SET status = 'expired', updated_at = ?
       WHERE status = 'active' AND expires_at <= ?`,
    )
    .run(nowIso, nowIso);

  sqlite
    .prepare(
      `UPDATE inspection_requests
       SET status = 'expired', updated_at = ?
       WHERE status = 'report_ready' AND decision_expires_at IS NOT NULL AND decision_expires_at <= ?`,
    )
    .run(nowIso, nowIso);

  sqlite
    .prepare(
      `UPDATE inspection_requests
       SET status = 'expired', updated_at = ?
       WHERE status = 'confirmed_reserved' AND fulfillment_expires_at IS NOT NULL AND fulfillment_expires_at <= ?`,
    )
    .run(nowIso, nowIso);
}

export function archiveExpiredListings(sqlite: Database.Database, nowIso: string): number {
  return sqlite
    .prepare(
      `UPDATE listings
       SET moderation_status = 'archived', archive_reason = 'expired', updated_at = ?
       WHERE moderation_status = 'active' AND expires_at <= ?`,
    )
    .run(nowIso, nowIso).changes;
}

export function getVariantAvailability(
  sqlite: Database.Database,
  variantId: string,
  nowIso: string,
): VariantAvailability | null {
  const variant = sqlite
    .prepare('SELECT id, listing_id, physical_stock FROM listing_variants WHERE id = ?')
    .get(variantId) as { id: string; listing_id: string; physical_stock: number } | undefined;

  if (!variant) return null;

  const resSum = sqlite
    .prepare(
      `SELECT COALESCE(SUM(qty), 0) AS total_reserved
       FROM inventory_reservations
       WHERE variant_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)`,
    )
    .get(variantId, nowIso) as { total_reserved: number };

  const inspectionRow = sqlite
    .prepare(
      `SELECT holder_user_id
       FROM inventory_reservations
       WHERE variant_id = ? AND kind = 'inspection_hold' AND status = 'active'
         AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`,
    )
    .get(variantId, nowIso) as { holder_user_id: string } | undefined;

  const activeReservedQty = resSum?.total_reserved ?? 0;
  return {
    variantId: variant.id,
    listingId: variant.listing_id,
    physicalStock: variant.physical_stock,
    activeReservedQty,
    availableStock: computeAvailableStock(variant.physical_stock, activeReservedQty),
    inspectionHolderUserId: inspectionRow?.holder_user_id ?? null,
  };
}

export interface InventoryServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

export function recordOutsideSale(
  deps: InventoryServiceDeps,
  sellerId: string,
  variantId: string,
  quantity: number,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const row = deps.sqlite
      .prepare(
        `SELECT v.id, v.listing_id, v.physical_stock, l.seller_id
         FROM listing_variants v
         INNER JOIN listings l ON l.id = v.listing_id
         WHERE v.id = ?`,
      )
      .get(variantId) as
      | { id: string; listing_id: string; physical_stock: number; seller_id: string }
      | undefined;

    if (!row) {
      return { ok: false as const, status: 404 as const, error: 'الخيار المطلوب غير موجود.' };
    }
    if (row.seller_id !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تعديل مخزون هذه القطعة.' };
    }

    const availability = getVariantAvailability(deps.sqlite, variantId, nowIso)!;
    const check = canRecordOutsideSale(
      availability.physicalStock,
      availability.activeReservedQty,
      quantity,
    );
    if (!check.ok) {
      return { ok: false as const, status: 409 as const, error: check.error! };
    }

    const nextPhysical = row.physical_stock - quantity;
    deps.db
      .update(listingVariants)
      .set({ physicalStock: nextPhysical })
      .where(eq(listingVariants.id, variantId))
      .run();

    deps.db
      .update(listings)
      .set({ updatedAt: nowIso })
      .where(eq(listings.id, row.listing_id))
      .run();

    return {
      ok: true as const,
      variantId,
      physicalStock: nextPhysical,
      activeReservedQty: availability.activeReservedQty,
      availableStock: computeAvailableStock(nextPhysical, availability.activeReservedQty),
    };
  });

  return tx.immediate();
}

export function renewSellerListing(
  deps: InventoryServiceDeps,
  sellerId: string,
  listingId: string,
  confirmStockAvailable: boolean,
) {
  if (!confirmStockAvailable) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'يجب تأكيد توفر القطعة فعلياً قبل التجديد.',
    };
  }

  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
    if (!listing) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }
    if (listing.sellerId !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تجديد هذا الإعلان.' };
    }
    if (listing.moderationStatus === 'rejected') {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'لا يمكن تجديد إعلان مرفوض إدارياً دون تعديله.',
      };
    }
    if (listing.moderationStatus === 'archived' && listing.archiveReason !== 'expired') {
      return {
        ok: false as const,
        status: 403 as const,
        error: 'تمت أرشفة الإعلان بقرار إداري ولا يمكن تجديده إلا بعد مراجعة وموافقة الإدارة.',
      };
    }

    const variants = deps.sqlite
      .prepare('SELECT id FROM listing_variants WHERE listing_id = ?')
      .all(listingId) as Array<{ id: string }>;
    const availableStock = variants.reduce(
      (sum, v) => sum + (getVariantAvailability(deps.sqlite, v.id, nowIso)?.availableStock ?? 0),
      0,
    );

    if (availableStock <= 0) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'لا يمكن تجديد الإعلان لأن الكمية المتاحة غير المحجوزة تساوي صفراً.',
      };
    }

    const expiryDays = computeListingExpiryDays(
      listing.sellerChannel as SellerChannel,
      listing.listingType as ListingType,
    );
    const nextExpiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000).toISOString();
    const nextStatus =
      listing.moderationStatus === 'archived' && listing.archiveReason === 'expired'
        ? 'active'
        : listing.moderationStatus;

    deps.db
      .update(listings)
      .set({
        expiresAt: nextExpiresAt,
        moderationStatus: nextStatus,
        archiveReason: null,
        updatedAt: nowIso,
      })
      .where(eq(listings.id, listingId))
      .run();

    return {
      ok: true as const,
      expiresAt: nextExpiresAt,
      moderationStatus: nextStatus,
    };
  });

  return tx.immediate();
}
