import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import { type SellerChannel, type ServiceMode } from '../../domain/pricing/fees';
import { cartItems, checkoutSessions, listingVariants, listings, users } from '../db/schema';
import { expireStaleHolds, getVariantAvailability } from './inventory-service';

import { cancelActiveSessionInTx } from './checkout-cancel';
import { getBuyerFulfillmentRestriction, resolveValidOffer, type CheckoutLineRequest, type CheckoutServiceDeps, type SnapshotItem } from './checkout-helpers';

function cancelHoldsForVariantInTx(
  deps: CheckoutServiceDeps,
  userId: string,
  variantId: string,
  nowIso: string,
) {
  const activeSessions = deps.db
    .select()
    .from(checkoutSessions)
    .where(and(eq(checkoutSessions.buyerId, userId), eq(checkoutSessions.status, 'active')))
    .all();

  const cancelledCheckoutSessionIds: string[] = [];
  const restoredInspectionIds: string[] = [];
  for (const session of activeSessions) {
    let matchesVariant = false;
    try {
      const items = JSON.parse(session.itemsSnapshotJson) as Array<{ variantId?: string }>;
      matchesVariant = Array.isArray(items) && items.some((it) => it.variantId === variantId);
    } catch {
      matchesVariant = false;
    }
    if (!matchesVariant) continue;
    const restored = cancelActiveSessionInTx(deps, session, nowIso);
    cancelledCheckoutSessionIds.push(session.id);
    restoredInspectionIds.push(...restored);
  }
  return { cancelledCheckoutSessionIds, restoredInspectionIds };
}

export function addToCart(
  deps: CheckoutServiceDeps,
  userId: string,
  params: CheckoutLineRequest,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const listing = deps.db.select().from(listings).where(eq(listings.id, params.listingId)).get();
    if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
      return { ok: false as const, status: 404 as const, error: 'القطعة غير متاحة للشراء.' };
    }
    if (listing.listingType === 'donation') {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'التبرعات لا تُضاف لسلة الشراء، بل تُطلب عبر مسار التبرع الخاص.',
      };
    }
    if (listing.sellerId === userId) {
      return { ok: false as const, status: 400 as const, error: 'لا يمكنك شراء قطعتك الخاصة.' };
    }

    const variant = deps.db
      .select()
      .from(listingVariants)
      .where(eq(listingVariants.id, params.variantId))
      .get();
    if (!variant || variant.listingId !== listing.id) {
      return { ok: false as const, status: 404 as const, error: 'المقاس غير موجود.' };
    }

    if (params.offerId) {
      const offerCheck = resolveValidOffer(deps.db, {
        offerId: params.offerId,
        buyerId: userId,
        variantId: variant.id,
        quantity: params.quantity,
        nowIso,
      });
      if (!offerCheck.ok) {
        return offerCheck;
      }
    }

    const avail = getVariantAvailability(deps.sqlite, variant.id, nowIso);
    if (!avail || avail.availableStock < params.quantity) {
      return { ok: false as const, status: 409 as const, error: 'الكمية المطلوبة غير متوفرة حالياً.' };
    }

    const existing = deps.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.variantId, variant.id)))
      .get();

    if (existing) {
      const nextOfferId = params.offerId ?? existing.offerId;
      deps.db
        .update(cartItems)
        .set({
          quantity: params.quantity,
          offerId: nextOfferId,
        })
        .where(eq(cartItems.id, existing.id))
        .run();
      const changed = existing.quantity !== params.quantity || nextOfferId !== existing.offerId;
      const cancelled = changed
        ? cancelHoldsForVariantInTx(deps, userId, variant.id, nowIso)
        : { cancelledCheckoutSessionIds: [] as string[], restoredInspectionIds: [] as string[] };
      return { ok: true as const, cartItemId: existing.id, ...cancelled };
    }

    const cartItemId = `crt_${crypto.randomUUID()}`;
    deps.db
      .insert(cartItems)
      .values({
        id: cartItemId,
        userId,
        listingId: listing.id,
        variantId: variant.id,
        quantity: params.quantity,
        offerId: params.offerId ?? null,
        createdAt: nowIso,
      })
      .run();

    return {
      ok: true as const,
      cartItemId,
      cancelledCheckoutSessionIds: [] as string[],
      restoredInspectionIds: [] as string[],
    };
  });

  return tx.immediate();
}

export function getCartGroupedBySeller(
  deps: CheckoutServiceDeps,
  userId: string,
  requestedSessionId?: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
  });
  tx.immediate();

  const rows = deps.db
    .select({
      cartItemId: cartItems.id,
      listingId: cartItems.listingId,
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      offerId: cartItems.offerId,
      titleAr: listings.titleAr,
      sellerId: listings.sellerId,
      sellerChannel: listings.sellerChannel,
      serviceMode: listings.serviceMode,
      listingPriceAgorot: listings.priceAgorot,
      sizeLabel: listingVariants.sizeLabel,
      colorAr: listingVariants.colorAr,
      variantPriceAgorot: listingVariants.variantPriceAgorot,
      aliasName: users.aliasName,
      shopName: users.shopName,
      isApprovedMerchant: users.isApprovedMerchant,
      coverThumbKey: sql<string | null>`(
        SELECT thumb_key FROM listing_photos WHERE listing_id = ${listings.id} ORDER BY sort_order, rowid LIMIT 1
      )`,
      hasInspectionHold: sql<number>`EXISTS (
        SELECT 1 FROM inventory_reservations r
        INNER JOIN inspection_requests i ON i.id = r.inspection_id
        WHERE r.variant_id = ${listingVariants.id} AND r.holder_user_id = ${userId}
          AND r.kind = 'inspection_hold' AND r.status = 'active'
          AND (r.expires_at IS NULL OR r.expires_at > ${nowIso})
      )`,
    })
    .from(cartItems)
    .innerJoin(listings, eq(cartItems.listingId, listings.id))
    .innerJoin(listingVariants, eq(cartItems.variantId, listingVariants.id))
    .innerJoin(users, eq(listings.sellerId, users.id))
    .where(eq(cartItems.userId, userId))
    .all();

  const groupsMap = new Map<
    string,
    {
      sellerId: string;
      sellerDisplayName: string;
      sellerChannel: SellerChannel;
      serviceMode: ServiceMode;
      items: Array<{
        cartItemId: string;
        listingId: string;
        variantId: string;
        titleAr: string;
        sizeLabel: string;
        colorAr: string;
        quantity: number;
        unitPriceAgorot: number;
        availableStock: number;
        offerId: string | null;
        offerExpired?: boolean;
        offerNoticeAr?: string;
        hasInspectionHold?: boolean;
        thumbUrl: string | null;
      }>;
    }
  >();

  const cleanSessionId = requestedSessionId?.trim();
  const heldRow = cleanSessionId
    ? deps.sqlite
        .prepare<
          [string, string, string],
          { id: string; expires_at: string; fulfillment_method: string; quoted_delivery_fee_agorot: number | null; items_snapshot_json: string }
        >(
          `SELECT id, expires_at, fulfillment_method, quoted_delivery_fee_agorot, items_snapshot_json FROM checkout_sessions
           WHERE id = ? AND buyer_id = ? AND status = 'active' AND expires_at > ? LIMIT 1`,
        )
        .get(cleanSessionId, userId, nowIso)
    : deps.sqlite
        .prepare<
          [string, string],
          { id: string; expires_at: string; fulfillment_method: string; quoted_delivery_fee_agorot: number | null; items_snapshot_json: string }
        >(
          `SELECT id, expires_at, fulfillment_method, quoted_delivery_fee_agorot, items_snapshot_json FROM checkout_sessions
           WHERE buyer_id = ? AND status = 'active' AND expires_at > ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(userId, nowIso);
  const heldByVariant = new Map<string, SnapshotItem>();
  let heldSnapshots: SnapshotItem[] = [];
  if (heldRow) {
    try {
      const snaps = JSON.parse(heldRow.items_snapshot_json) as SnapshotItem[];
      if (Array.isArray(snaps)) {
        heldSnapshots = snaps;
        for (const snap of snaps) {
          if (snap?.variantId) heldByVariant.set(snap.variantId, snap);
        }
      }
    } catch {
      // Ignore malformed historical snapshots.
    }
  }

  for (const r of rows) {
    let unitPrice = r.variantPriceAgorot ?? r.listingPriceAgorot;
    let validOfferId: string | null = null;
    let offerExpired = false;
    let offerNoticeAr: string | undefined;
    const heldSnap = heldByVariant.get(r.variantId);
    if (r.offerId && heldSnap && heldSnap.offerId === r.offerId && r.quantity <= heldSnap.quantity) {
      unitPrice = heldSnap.unitPriceAgorot;
      validOfferId = r.offerId;
    } else if (r.offerId) {
      const offerCheck = resolveValidOffer(deps.db, {
        offerId: r.offerId,
        buyerId: userId,
        variantId: r.variantId,
        quantity: r.quantity,
        nowIso,
      });
      if (offerCheck.ok) {
        unitPrice = offerCheck.agreedPriceAgorot;
        validOfferId = r.offerId;
      } else {
        offerExpired = offerCheck.status === 410;
        offerNoticeAr =
          offerCheck.status === 410
            ? 'انتهت مهلة السعر المتفق عليه وعاد السعر الأصلي.'
            : offerCheck.status === 409 && offerCheck.error.includes('استخدام')
              ? 'تم استخدام العرض السعري مسبقاً وعاد السعر الأصلي.'
              : offerCheck.status === 400
                ? offerCheck.error
                : 'لم يعد العرض السعري متاحاً وعاد السعر الأصلي.';
      }
    }

    const avail = getVariantAvailability(deps.sqlite, r.variantId, nowIso);
    const sellerDisplayName =
      r.sellerChannel === 'merchant' && r.isApprovedMerchant && r.shopName ? r.shopName : r.aliasName;

    const groupKey = `${r.sellerId}::${r.sellerChannel}::${r.serviceMode}`;
    let group = groupsMap.get(groupKey);
    if (!group) {
      group = {
        sellerId: r.sellerId,
        sellerDisplayName,
        sellerChannel: r.sellerChannel,
        serviceMode: r.serviceMode,
        items: [],
      };
      groupsMap.set(groupKey, group);
    }

    group.items.push({
      cartItemId: r.cartItemId,
      listingId: r.listingId,
      variantId: r.variantId,
      titleAr: r.titleAr,
      sizeLabel: r.sizeLabel,
      colorAr: r.colorAr,
      quantity: r.quantity,
      unitPriceAgorot: unitPrice,
      availableStock: avail?.availableStock ?? 0,
      offerId: validOfferId,
      ...(offerExpired ? { offerExpired: true } : {}),
      ...(offerNoticeAr ? { offerNoticeAr } : {}),
      ...(r.hasInspectionHold ? { hasInspectionHold: true } : {}),
      thumbUrl: r.coverThumbKey ? `/uploads/${r.coverThumbKey}` : null,
    });
  }

  type HeldGroup = {
    sellerId: string;
    sellerDisplayName: string;
    sellerChannel: SellerChannel;
    serviceMode: ServiceMode;
    items: Array<{
      cartItemId: string;
      removable: boolean;
      listingId: string;
      variantId: string;
      titleAr: string;
      sizeLabel: string;
      colorAr: string;
      quantity: number;
      unitPriceAgorot: number;
      availableStock: number;
      offerId: string | null;
      thumbUrl: string | null;
    }>;
  };
  let heldSession: {
    checkoutSessionId: string;
    expiresAt: string;
    fulfillmentMethod: string;
    parcelFeeAgorot: number;
    groups: HeldGroup[];
  } | null = null;

  if (heldRow && heldSnapshots.length > 0) {
    const sellerIds = [...new Set(heldSnapshots.map((s) => s.sellerId))];
    const sellerRows = sellerIds.length > 0
      ? deps.db
          .select({ id: users.id, aliasName: users.aliasName, shopName: users.shopName, isApprovedMerchant: users.isApprovedMerchant })
          .from(users)
          .where(inArray(users.id, sellerIds))
          .all()
      : [];
    const sellersById = new Map(sellerRows.map((s) => [s.id, s]));
    const heldGroupsMap = new Map<string, HeldGroup>();
    for (const snap of heldSnapshots) {
      const seller = sellersById.get(snap.sellerId);
      const sellerDisplayName =
        snap.sellerChannel === 'merchant' && seller?.isApprovedMerchant && seller.shopName
          ? seller.shopName
          : seller?.aliasName ?? 'بائع';
      const groupKey = `${snap.sellerId}::${snap.sellerChannel}::${snap.serviceMode}`;
      let grp = heldGroupsMap.get(groupKey);
      if (!grp) {
        grp = { sellerId: snap.sellerId, sellerDisplayName, sellerChannel: snap.sellerChannel, serviceMode: snap.serviceMode, items: [] };
        heldGroupsMap.set(groupKey, grp);
      }
      const dbRow = rows.find((r) => r.variantId === snap.variantId);
      grp.items.push({
        cartItemId: dbRow?.cartItemId ?? `held:${snap.variantId}`,
        removable: Boolean(dbRow),
        listingId: snap.listingId,
        variantId: snap.variantId,
        titleAr: snap.titleAr,
        sizeLabel: snap.sizeLabel,
        colorAr: snap.colorAr,
        quantity: snap.quantity,
        unitPriceAgorot: snap.unitPriceAgorot,
        availableStock: snap.quantity,
        offerId: snap.offerId,
        thumbUrl: snap.photoUrl,
      });
    }
    heldSession = {
      checkoutSessionId: heldRow.id,
      expiresAt: heldRow.expires_at,
      fulfillmentMethod: heldRow.fulfillment_method,
      parcelFeeAgorot:
        heldRow.quoted_delivery_fee_agorot ??
        (deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT),
      groups: [...heldGroupsMap.values()],
    };
  }

  return {
    groups: [...groupsMap.values()],
    heldSession,
    defaultParcelDeliveryFeeAgorot:
      deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT,
    buyerFulfillmentRestriction: getBuyerFulfillmentRestriction(deps, userId),
  };
}

export function removeCartItem(deps: CheckoutServiceDeps, userId: string, cartItemId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    const existing = deps.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.id, cartItemId), eq(cartItems.userId, userId)))
      .get();
    if (!existing) {
      return { ok: false as const, status: 404 as const, error: 'العنصر غير موجود في السلة.' };
    }
    deps.db.delete(cartItems).where(eq(cartItems.id, cartItemId)).run();

    const { cancelledCheckoutSessionIds, restoredInspectionIds } = cancelHoldsForVariantInTx(
      deps,
      userId,
      existing.variantId,
      nowIso,
    );

    return { ok: true as const, cancelledCheckoutSessionIds, restoredInspectionIds };
  });

  return tx.immediate();
}

/**
 * Reserves exact requested variant quantities for 10 minutes inside BEGIN IMMEDIATE.
 * Rejects duplicate variant IDs and fails atomically if any item lacks available stock.
 */
