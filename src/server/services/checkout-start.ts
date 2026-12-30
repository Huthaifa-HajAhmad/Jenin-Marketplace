import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { CHECKOUT_HOLD_MINUTES } from '../../domain/inventory/rules';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import { cartItems, checkoutSessions, inspectionRequests, inventoryReservations, listingPhotos, listingVariants, listings } from '../db/schema';
import { expireStaleHolds } from './inventory-service';

import { checkDeliveryEligibility, resolveValidOffer, supportsFulfillment, type CheckoutLineRequest, type CheckoutServiceDeps, type SnapshotItem } from './checkout-helpers';

export function startCheckout(
  deps: CheckoutServiceDeps,
  buyerId: string,
  params: {
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
    expectedItemsAgorot?: number;
    expectedDeliveryFeeAgorot?: number;
    items?: CheckoutLineRequest[];
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + CHECKOUT_HOLD_MINUTES * 60 * 1000).toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    // Note: keep independent active holds intact (concurrent multi-round checkout relies on it);
    // only cart-item removal cancels holds referencing the removed variant.
    const fromDbCart = !params.items || params.items.length === 0;
    let lineRequests: CheckoutLineRequest[] = params.items ?? [];
    if (fromDbCart) {
      const dbCart = deps.db.select().from(cartItems).where(eq(cartItems.userId, buyerId)).all();
      lineRequests = dbCart.map((c) => ({
        cartItemId: c.id,
        listingId: c.listingId,
        variantId: c.variantId,
        quantity: c.quantity,
        offerId: c.offerId ?? undefined,
      }));
    }

    if (lineRequests.length === 0) {
      return { ok: false as const, status: 400 as const, error: 'السلة فارغة.' };
    }

    const deliveryCheck = checkDeliveryEligibility(deps, buyerId, params.fulfillmentMethod);
    if (!deliveryCheck.ok) return deliveryCheck;

    // Prevent duplicate variant lines from double-counting available stock within one checkout
    const seenVariantIds = new Set<string>();
    for (const req of lineRequests) {
      if (seenVariantIds.has(req.variantId)) {
        return {
          ok: false as const,
          status: 400 as const,
          error: 'لا يمكن تكرار نفس المقاس في أكثر من سطر داخل نفس عملية الدفع.',
        };
      }
      seenVariantIds.add(req.variantId);
    }

    const snapshots: SnapshotItem[] = [];
    const inspectionIdsToConvert: string[] = [];
    const staleCartOffersToClear: Array<{ cartItemId: string; offerId: string }> = [];

    for (const req of lineRequests) {
      const listing = deps.db.select().from(listings).where(eq(listings.id, req.listingId)).get();
      if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
        return { ok: false as const, status: 404 as const, error: 'أحد الإعلانات غير متاح حالياً.' };
      }
      if (listing.listingType === 'donation') {
        return { ok: false as const, status: 400 as const, error: 'لا يمكن شراء تبرع مجاني.' };
      }
      if (listing.sellerId === buyerId) {
        return { ok: false as const, status: 400 as const, error: 'لا يمكنك شراء قطعتك.' };
      }

      const variant = deps.db
        .select()
        .from(listingVariants)
        .where(eq(listingVariants.id, req.variantId))
        .get();
      if (!variant || variant.listingId !== listing.id) {
        return { ok: false as const, status: 404 as const, error: 'المقاس المطلوب غير موجود.' };
      }

      const myInspectionHold = deps.sqlite
        .prepare(
          `SELECT r.id, r.inspection_id, i.status AS insp_status
           FROM inventory_reservations r
           INNER JOIN inspection_requests i ON i.id = r.inspection_id
           WHERE r.variant_id = ? AND r.holder_user_id = ? AND r.kind = 'inspection_hold'
             AND r.status = 'active' AND (r.expires_at IS NULL OR r.expires_at > ?)
           LIMIT 1`,
        )
        .get(variant.id, buyerId, nowIso) as
        | { id: string; inspection_id: string; insp_status: string }
        | undefined;

      if (!supportsFulfillment(listing.fulfillmentOptionsJson, params.fulfillmentMethod, {
        serviceMode: listing.serviceMode,
        hasInspectionHold: Boolean(myInspectionHold),
      })) {
        return {
          ok: false as const,
          status: 400 as const,
          error: `الإعلان (${listing.titleAr}) لا يدعم طريقة الاستلام أو التوصيل المختارة.`,
        };
      }

      if (myInspectionHold && myInspectionHold.insp_status === 'confirmed_reserved') {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'الفحص ما زال جارياً على هذه القطعة؛ انتظر تقرير الفحص أولاً.',
        };
      }

      const reservedByOthers = deps.sqlite
        .prepare(
          `SELECT COALESCE(SUM(qty), 0) AS total_reserved
           FROM inventory_reservations
           WHERE variant_id = ? AND status = 'active'
             AND (expires_at IS NULL OR expires_at > ?)
             AND NOT (id = ?)`,
        )
        .get(variant.id, nowIso, myInspectionHold?.id ?? '__none__') as { total_reserved: number };

      const availableForThisBuyer = variant.physicalStock - (reservedByOthers?.total_reserved ?? 0);
      if (availableForThisBuyer < req.quantity) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `الكمية المطلوبة من (${listing.titleAr} - ${variant.sizeLabel}) محجوزة أو غير متوفرة.`,
        };
      }

      let unitPrice = variant.variantPriceAgorot ?? listing.priceAgorot;
      let usedOfferId: string | null = null;
      if (req.offerId) {
        const offerCheck = resolveValidOffer(deps.db, {
          offerId: req.offerId,
          buyerId,
          variantId: variant.id,
          quantity: req.quantity,
          nowIso,
        });
        if (!offerCheck.ok) {
          if (fromDbCart && req.cartItemId && params.expectedItemsAgorot !== undefined) {
            staleCartOffersToClear.push({ cartItemId: req.cartItemId, offerId: req.offerId });
          } else {
            return offerCheck;
          }
        } else {
          unitPrice = offerCheck.agreedPriceAgorot;
          usedOfferId = offerCheck.offer.id;
        }
      }

      const photo = deps.db
        .select({ thumbKey: listingPhotos.thumbKey })
        .from(listingPhotos)
        .where(eq(listingPhotos.listingId, listing.id))
        .get();

      if (myInspectionHold) {
        inspectionIdsToConvert.push(myInspectionHold.inspection_id);
      }

      snapshots.push({
        listingId: listing.id,
        variantId: variant.id,
        sellerId: listing.sellerId,
        sellerChannel: listing.sellerChannel,
        listingType: listing.listingType,
        serviceMode: listing.serviceMode,
        titleAr: listing.titleAr,
        descriptionAr: listing.descriptionAr,
        photoUrl: photo ? `/uploads/${photo.thumbKey}` : null,
        sizeLabel: variant.sizeLabel,
        colorAr: variant.colorAr,
        quantity: req.quantity,
        unitPriceAgorot: unitPrice,
        estimatedValueAgorot: listing.estimatedValueAgorot,
        offerId: usedOfferId,
        inspectionId: myInspectionHold?.inspection_id ?? null,
      });
    }

    const distinctSellerCount = new Set(snapshots.map((s) => s.sellerId)).size;
    if (params.fulfillmentMethod === 'hub_delivery' && distinctSellerCount < 2) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'التوصيل المُجمّع من المركز متاح فقط عند الشراء من أكثر من بائع في سلة واحدة؛ استخدم التوصيل المباشر.',
      };
    }

    const parcelFeeAgorot = deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT;
    const bucketCount = new Set(snapshots.map((s) => `${s.sellerId}::${s.sellerChannel}::${s.serviceMode}`)).size;
    const quotedParcelFeeAgorot = params.fulfillmentMethod === 'shop_pickup' ? 0 : parcelFeeAgorot;
    const actualDeliveryAgorot =
      params.fulfillmentMethod === 'shop_pickup'
        ? 0
        : params.fulfillmentMethod === 'hub_delivery'
          ? parcelFeeAgorot
          : bucketCount * parcelFeeAgorot;
    const actualItemsAgorot = snapshots.reduce((sum, s) => sum + s.unitPriceAgorot * s.quantity, 0);
    if (
      (params.expectedItemsAgorot !== undefined && actualItemsAgorot !== params.expectedItemsAgorot) ||
      (params.expectedDeliveryFeeAgorot !== undefined && actualDeliveryAgorot !== params.expectedDeliveryFeeAgorot)
    ) {
      return {
        ok: false as const,
        status: 409 as const,
        code: 'CART_PRICE_CHANGED' as const,
        error: 'تغيّر إجمالي السلة أو أجرة التوصيل. راجع الإجمالي المحدّث ثم اضغط للمتابعة.',
      };
    }

    for (const stale of staleCartOffersToClear) {
      deps.sqlite
        .prepare('UPDATE cart_items SET offer_id = NULL WHERE id = ? AND offer_id = ?')
        .run(stale.cartItemId, stale.offerId);
    }

    const checkoutSessionId = `chk_${crypto.randomUUID()}`;
    deps.db
      .insert(checkoutSessions)
      .values({
        id: checkoutSessionId,
        buyerId,
        fulfillmentMethod: params.fulfillmentMethod,
        status: 'active',
        quotedDeliveryFeeAgorot: quotedParcelFeeAgorot,
        itemsSnapshotJson: JSON.stringify(snapshots),
        expiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    for (const inspId of inspectionIdsToConvert) {
      deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'converted', updated_at = ?
           WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`,
        )
        .run(nowIso, inspId);
      deps.db
        .update(inspectionRequests)
        .set({ status: 'proceeded', decidedAt: nowIso, updatedAt: nowIso })
        .where(eq(inspectionRequests.id, inspId))
        .run();
    }

    for (const item of snapshots) {
      deps.db
        .insert(inventoryReservations)
        .values({
          id: `res_${crypto.randomUUID()}`,
          variantId: item.variantId,
          listingId: item.listingId,
          holderUserId: buyerId,
          kind: 'checkout_hold',
          qty: item.quantity,
          status: 'active',
          inspectionId: item.inspectionId,
          checkoutSessionId,
          expiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();
    }

    return {
      ok: true as const,
      checkoutSessionId,
      expiresAt,
      fulfillmentMethod: params.fulfillmentMethod,
      quotedDeliveryFeeAgorot: quotedParcelFeeAgorot,
      items: snapshots,
    };
  });

  return tx.immediate();
}
