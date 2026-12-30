import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { computeSellerOrderDeadlines } from '../../domain/inventory/rules';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import { determineReturnPolicyCode } from '../../domain/orders/state-machine';
import { calculateProceeds } from '../../domain/pricing/fees';
import { computeReturnWindowHours } from '../../domain/settlement/ledger';
import type { DeliveryDetails } from '../../shared/contracts/shop';
import { cartItems, checkoutSessions, inventoryReservations, listings, orderItems, orders, users } from '../db/schema';
import { ensureConsolidationGroup, evaluateConsolidationGroupStatus } from './fulfillment-service';
import { expireStaleHolds } from './inventory-service';
import { saveDeliveryDetails } from './order-delivery';

import { checkDeliveryEligibility, supportsFulfillment, type CheckoutServiceDeps, type SnapshotItem } from './checkout-helpers';

class AbortCheckoutError extends Error {
  constructor(
    public readonly status: 400 | 409 | 410,
    public readonly errorAr: string,
  ) {
    super(errorAr);
  }
}

/**
 * Submits an active checkout session within the 10-minute hold window, splitting orders
 * by (sellerId, sellerChannel, serviceMode) so mixed personal/merchant/managed items never
 * cross-contaminate policies, consuming accepted offers atomically, and quoting delivery fees.
 */
export function submitCheckout(
  deps: CheckoutServiceDeps,
  buyerId: string,
  checkoutSessionId: string,
  delivery?: DeliveryDetails,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const session = deps.db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .get();

    if (!session) {
      return { ok: false as const, status: 404 as const, error: 'جلسة إتمام الطلب غير موجودة.' };
    }
    if (session.buyerId !== buyerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية هذه الجلسة.' };
    }
    if (session.status === 'expired' || session.expiresAt <= nowIso) {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'انتهت مهلة حجز السلة (10 دقائق). أعد بدء إتمام الطلب للتحقق من التوفر.',
      };
    }
    if (session.status !== 'active') {
      return { ok: false as const, status: 409 as const, error: 'تم إرسال هذه الجلسة مسبقاً أو إلغاؤها.' };
    }

    const deliveryCheck = checkDeliveryEligibility(deps, buyerId, session.fulfillmentMethod);
    if (!deliveryCheck.ok) return deliveryCheck;
    const isDelivery = session.fulfillmentMethod !== 'shop_pickup';
    if (isDelivery && !delivery) {
      return { ok: false as const, status: 400 as const, code: 'DELIVERY_DETAILS_REQUIRED', error: 'اكتب عنوان التوصيل أولاً.' };
    }
    if (isDelivery) {
      const buyer = deps.db.select({ phoneE164: users.phoneE164 }).from(users).where(eq(users.id, buyerId)).get();
      const hasAccountPhone = Boolean(
        buyer?.phoneE164 && !buyer.phoneE164.startsWith('unverified-') && !buyer.phoneE164.startsWith('deleted-'),
      );
      if (!hasAccountPhone && !delivery?.phone) {
        return {
          ok: false as const,
          status: 400 as const,
          code: 'DELIVERY_PHONE_REQUIRED',
          error: 'أدخل رقم هاتف للتواصل عند توصيل الطرد.',
        };
      }
    }

    const parcelFeeAgorot =
      session.quotedDeliveryFeeAgorot ?? deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT;
    const snapshots = JSON.parse(session.itemsSnapshotJson) as SnapshotItem[];
    if (session.fulfillmentMethod === 'hub_delivery' && new Set(snapshots.map((s) => s.sellerId)).size < 2) {
      throw new AbortCheckoutError(400, 'التوصيل المُجمّع من المركز متاح فقط للسلال متعددة البائعين.');
    }
    for (const item of snapshots) {
      const liveListing = deps.db
        .select({
          titleAr: listings.titleAr,
          fulfillmentOptionsJson: listings.fulfillmentOptionsJson,
          moderationStatus: listings.moderationStatus,
          expiresAt: listings.expiresAt,
          listingType: listings.listingType,
          sellerId: listings.sellerId,
        })
        .from(listings)
        .where(eq(listings.id, item.listingId))
        .get();
      if (
        !liveListing ||
        liveListing.moderationStatus !== 'active' ||
        liveListing.expiresAt <= nowIso ||
        liveListing.listingType === 'donation' ||
        liveListing.sellerId === buyerId
      ) {
        throw new AbortCheckoutError(
          409,
          `الإعلان (${item.titleAr}) لم يعد متاحاً للشراء. أزل القطعة وأعد بدء إتمام الطلب.`,
        );
      }
      if (!supportsFulfillment(liveListing.fulfillmentOptionsJson, session.fulfillmentMethod, {
        serviceMode: item.serviceMode,
        hasInspectionHold: Boolean(item.inspectionId),
      })) {
        throw new AbortCheckoutError(
          400,
          `الإعلان (${item.titleAr}) لا يدعم طريقة الاستلام أو التوصيل المختارة.`,
        );
      }
    }
    const checkoutGroupId = `grp_${crypto.randomUUID()}`;

    // Group strictly by sellerId + sellerChannel + serviceMode (MVP #11 + #5)
    const orderBuckets = new Map<string, SnapshotItem[]>();
    for (const item of snapshots) {
      const bucketKey = `${item.sellerId}::${item.sellerChannel}::${item.serviceMode}`;
      const list = orderBuckets.get(bucketKey) ?? [];
      list.push(item);
      orderBuckets.set(bucketKey, list);
    }

    const createdOrders: Array<typeof orders.$inferSelect> = [];
    let hubParcelCharged = false;

    for (const bucketItems of orderBuckets.values()) {
      const first = bucketItems[0]!;
      const orderId = `ord_${crypto.randomUUID()}`;
      let subtotalAgorot = 0;
      let commissionAgorot = 0;
      let sellerProceedsAgorot = 0;

      const computedItems = bucketItems.map((item) => {
        const lineTotal = item.unitPriceAgorot * item.quantity;
        const proceeds = calculateProceeds({
          listingType: item.listingType ?? 'sale',
          serviceMode: item.serviceMode,
          salePriceAgorot: lineTotal,
          estimatedValueAgorot:
            item.serviceMode === 'managed'
              ? (item.estimatedValueAgorot ?? item.unitPriceAgorot) * item.quantity
              : null,
        });
        subtotalAgorot += lineTotal;
        commissionAgorot += proceeds.feeAgorot;
        sellerProceedsAgorot += proceeds.netProceedsBeforeInboundAgorot;
        return {
          item,
          lineTotal,
          feeRateBps: proceeds.feeRateBps,
          feeAgorot: proceeds.feeAgorot,
          returnPolicyCode: determineReturnPolicyCode(first.sellerChannel),
          returnWindowHours:
            first.sellerChannel === 'merchant'
              ? (deps.merchantReturnWindowHours ?? deps.returnWindowHours ?? computeReturnWindowHours('merchant'))
              : (deps.returnWindowHours ?? computeReturnWindowHours('personal')),
        };
      });

      const deadlines = computeSellerOrderDeadlines(first.sellerChannel, now);
      const commissionRateBps = first.serviceMode === 'managed' ? 2000 : 500;
      const returnPolicyCode = determineReturnPolicyCode(first.sellerChannel);
      const returnWindowHours =
        first.sellerChannel === 'merchant'
          ? (deps.merchantReturnWindowHours ?? deps.returnWindowHours ?? computeReturnWindowHours('merchant'))
          : (deps.returnWindowHours ?? computeReturnWindowHours('personal'));

      let quotedDeliveryFeeAgorot = 0;
      let shippingConsentAt: string | null = null;
      if (session.fulfillmentMethod === 'hub_delivery') {
        if (!hubParcelCharged) {
          quotedDeliveryFeeAgorot = parcelFeeAgorot;
          hubParcelCharged = true;
        }
        shippingConsentAt = nowIso;
      } else if (session.fulfillmentMethod === 'direct_courier') {
        quotedDeliveryFeeAgorot = parcelFeeAgorot;
        shippingConsentAt = nowIso;
      }

      const isManagedHubItem = first.serviceMode === 'managed';

      deps.db
        .insert(orders)
        .values({
          id: orderId,
          checkoutGroupId,
          checkoutSessionId,
          buyerId,
          sellerId: first.sellerId,
          sellerChannel: first.sellerChannel,
          serviceMode: first.serviceMode,
          fulfillmentMethod: session.fulfillmentMethod,
          status: isManagedHubItem ? 'ready_for_handover' : 'pending_seller_confirmation',
          paymentStatus: 'outstanding',
          custodyStatus: isManagedHubItem ? 'at_hub' : 'with_seller',
          arrivedAtHubAt: isManagedHubItem ? nowIso : null,
          confirmedAt: isManagedHubItem ? nowIso : null,
          subtotalAgorot,
          quotedDeliveryFeeAgorot,
          deliveryFeeAgorot: 0,
          shippingConsentAt,
          commissionRateBps,
          commissionAgorot,
          sellerProceedsAgorot,
          returnPolicyCode,
          returnWindowHours,
          confirmByAt: deadlines.confirmByIso,
          readyByAt: deadlines.readyByIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();

      for (const comp of computedItems) {
        const { item } = comp;
        const convertHold = deps.sqlite
          .prepare(
            `UPDATE inventory_reservations
             SET status = 'converted', updated_at = ?
             WHERE checkout_session_id = ? AND variant_id = ? AND kind = 'checkout_hold' AND status = 'active' AND qty = ?`,
          )
          .run(nowIso, checkoutSessionId, item.variantId, item.quantity);

        if (convertHold.changes !== 1) {
          throw new AbortCheckoutError(
            409,
            `تعذر تأكيد الحجز للقطعة (${item.titleAr}). انتهى الحجز أو تغير التوفر.`,
          );
        }

        if (item.offerId) {
          const consumeOffer = deps.sqlite
            .prepare(
              `UPDATE offers
               SET consumed_by_order_id = ?, consumed_at = ?, updated_at = ?
               WHERE id = ? AND buyer_id = ? AND variant_id = ? AND status = 'accepted' AND consumed_at IS NULL
                 AND (accepted_checkout_expires_at IS NULL OR accepted_checkout_expires_at > ?)`,
            )
            .run(orderId, nowIso, nowIso, item.offerId, buyerId, item.variantId, session.createdAt);
          if (consumeOffer.changes !== 1) {
            throw new AbortCheckoutError(
              409,
              `العرض السعري المرفق بالقطعة (${item.titleAr}) تم استخدامه مسبقاً أو لم يعد صالحاً.`,
            );
          }
        }

        deps.db
          .insert(orderItems)
          .values({
            id: `ori_${crypto.randomUUID()}`,
            orderId,
            listingId: item.listingId,
            variantId: item.variantId,
            sellerChannel: item.sellerChannel,
            serviceMode: item.serviceMode,
            titleArSnapshot: item.titleAr,
            descriptionArSnapshot: item.descriptionAr ?? '',
            photoUrlSnapshot: item.photoUrl ?? null,
            sizeLabel: item.sizeLabel,
            colorAr: item.colorAr,
            quantity: item.quantity,
            unitPriceAgorot: item.unitPriceAgorot,
            lineTotalAgorot: comp.lineTotal,
            commissionRateBps: comp.feeRateBps,
            commissionAgorot: comp.feeAgorot,
            returnPolicyCode: comp.returnPolicyCode,
            returnWindowHours: comp.returnWindowHours,
            offerId: item.offerId ?? null,
            inspectionId: item.inspectionId ?? null,
          })
          .run();

        deps.db
          .insert(inventoryReservations)
          .values({
            id: `res_${crypto.randomUUID()}`,
            variantId: item.variantId,
            listingId: item.listingId,
            holderUserId: buyerId,
            kind: 'order_allocation',
            qty: item.quantity,
            status: 'active',
            checkoutSessionId,
            orderId,
            expiresAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
      }

      createdOrders.push(deps.db.select().from(orders).where(eq(orders.id, orderId)).get()!);
    }

    deps.db
      .update(checkoutSessions)
      .set({ status: 'submitted', updatedAt: nowIso })
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .run();

    ensureConsolidationGroup(deps.db, {
      checkoutGroupId,
      buyerId,
      fulfillmentMethod: session.fulfillmentMethod,
      nowIso,
    });
    evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);

    if (isDelivery && delivery) saveDeliveryDetails(deps.db, checkoutSessionId, delivery, nowIso);

    const variantIds = snapshots.map((s) => s.variantId);
    if (variantIds.length > 0) {
      deps.db
        .delete(cartItems)
        .where(and(eq(cartItems.userId, buyerId), inArray(cartItems.variantId, variantIds)))
        .run();
    }

    return {
      ok: true as const,
      checkoutGroupId,
      orders: createdOrders,
    };
  });

  try {
    return tx.immediate();
  } catch (err) {
    if (err instanceof AbortCheckoutError) {
      return { ok: false as const, status: err.status, error: err.errorAr };
    }
    throw err;
  }
}
