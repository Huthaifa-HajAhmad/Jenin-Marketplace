import { eq } from 'drizzle-orm';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT, computeCollectionDeadline, computeDueCollectionReminders, validateDelayChoice, type BuyerDelayChoice } from '../../domain/orders/consolidation';
import { consolidationGroups, orders } from '../db/schema';
import { enqueueNotificationEvent } from './notification-queue-service';

import { ensureConsolidationGroup, evaluateConsolidationGroupStatus, isSellerLate, type FulfillmentServiceDeps } from './fulfillment-consolidation';
import { releaseAcceptedOffer } from './checkout-helpers';
import { chargeParcelOnce, ordersBeingCollected } from './parcel-fee';

export function applyBuyerDelayChoice(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  buyerId: string,
  checkoutGroupId: string,
  params: {
    choice: BuyerDelayChoice;
    consentGiven?: boolean;
    consentedExtraFeeAgorot?: number;
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const requiredExtraFeeAgorot =
    deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT;

  const tx = deps.sqlite.transaction(() => {
    const groupOrders = deps.db
      .select()
      .from(orders)
      .where(eq(orders.checkoutGroupId, checkoutGroupId))
      .all();

    if (groupOrders.length === 0) {
      return { ok: false as const, status: 404 as const, error: 'المجموعة غير موجودة.' };
    }
    if (groupOrders[0]!.buyerId !== buyerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تعديل هذا الطلب.' };
    }

    ensureConsolidationGroup(deps.db, {
      checkoutGroupId,
      buyerId,
      fulfillmentMethod: groupOrders[0]!.fulfillmentMethod,
      nowIso,
    });

    const evaluated = evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);
    if (!evaluated || evaluated.status !== 'delayed_buyer_choice') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'المجموعة ليست في حالة تأخير تتطلب قرار المشتري.',
      };
    }

    if (params.choice === 'split_delivery' && evaluated.fulfillmentMethod === 'shop_pickup') {
      return { ok: false as const, status: 400 as const, error: 'طلبك للاستلام من المحل، فلا يوجد شحن منفصل. اختر استلام الجاهز.' };
    }

    const validation = validateDelayChoice(params.choice, {
      consentGiven: params.consentGiven,
      consentedExtraFeeAgorot: params.consentedExtraFeeAgorot,
      requiredExtraFeeAgorot,
    });
    if (!validation.ok) {
      return { ok: false as const, status: 400 as const, error: validation.error };
    }

    if (params.choice === 'wait') {
      deps.db
        .update(consolidationGroups)
        .set({
          buyerDelayChoice: 'wait',
          status: 'waiting_arrivals',
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();

      const updated = deps.db
        .select()
        .from(consolidationGroups)
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .get()!;
      return { ok: true as const, group: updated };
    }

    const activeOrders = groupOrders.filter((o) => o.status !== 'cancelled' && o.status !== 'completed');
    const missingOrders = activeOrders.filter((o) => o.custodyStatus === 'with_seller');
    const arrivedOrders = activeOrders.filter((o) => o.custodyStatus === 'at_hub');
    // Everything at the shop that is not a pickup leaves in one parcel, also when an earlier one has not left yet.
    const waitingParcel = arrivedOrders.filter((o) => o.fulfillmentMethod === 'hub_delivery');
    const prevDispatched = JSON.parse(evaluated.dispatchedOrderIdsJson || '[]') as string[];
    const newlyArrived = arrivedOrders.filter((o) => !prevDispatched.includes(o.id));
    const nextDispatched = [...prevDispatched, ...newlyArrived.map((o) => o.id)];

    if (ordersBeingCollected(deps.db, activeOrders.map((o) => o.id)).size > 0) {
      return { ok: false as const, status: 409 as const, error: 'نراجع الآن دفع أحد طلبات هذه المجموعة. حاول مرة أخرى بعد قليل أو اسأل المحل.' };
    }

    if (params.choice === 'cancel_missing') {
      // Direct deliveries travel one by one, so a seller who is still on time keeps the order.
      const cancelledOrders = missingOrders.filter((o) => o.fulfillmentMethod !== 'direct_courier' || isSellerLate(o, nowIso));
      const isStillWaiting = cancelledOrders.length < missingOrders.length;
      for (const m of cancelledOrders) {
        deps.sqlite
          .prepare(
            `UPDATE inventory_reservations
             SET status = 'released', updated_at = ?
             WHERE order_id = ? AND status = 'active'`,
          )
          .run(nowIso, m.id);
        deps.db
          .update(orders)
          .set({
            status: 'cancelled',
            custodyStatus: 'cancelled',
            quotedDeliveryFeeAgorot: 0,
            cancelledAt: nowIso,
            cancellationType: 'buyer_delay_cancel',
            cancelReason: 'إلغاء المشتري للجزء المتأخر دون غرامة',
            updatedAt: nowIso,
          })
          .where(eq(orders.id, m.id))
          .run();
        releaseAcceptedOffer(deps.db, m.id, nowIso);
      }
      // One of the cancelled orders may have carried the fee of the parcel that still ships.
      chargeParcelOnce(deps.db, waitingParcel, Math.max(0, ...cancelledOrders.map((m) => m.quotedDeliveryFeeAgorot)), nowIso);

      const collectionStartedAt = evaluated.collectionStartedAt ?? (isStillWaiting ? null : nowIso);
      const collectionExpiresAt = evaluated.collectionExpiresAt ?? (isStillWaiting ? null : computeCollectionDeadline(now));

      for (const a of arrivedOrders) {
        deps.db
          .update(orders)
          .set({ status: 'ready_for_handover', updatedAt: nowIso })
          .where(eq(orders.id, a.id))
          .run();
      }

      deps.db
        .update(consolidationGroups)
        .set({
          status: isStillWaiting ? 'waiting_arrivals' : arrivedOrders.length > 0 ? 'ready_for_collection' : 'completed',
          buyerDelayChoice: params.choice,
          extraShippingConsentAgorot: 0,
          collectionStartedAt,
          collectionExpiresAt,
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();

      const updated = deps.db
        .select()
        .from(consolidationGroups)
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .get()!;
      return { ok: true as const, group: updated };
    }

    if (newlyArrived.length === 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا توجد قطع واصلة للمركز لشحنها أو استلامها الآن.',
      };
    }

    // One deadline for everything at the shop. A new arrival restarts it, so the buyer can collect all of it in one visit.
    const collectionStartedAt = nowIso;
    const collectionExpiresAt = computeCollectionDeadline(now);

    if (params.choice === 'split_delivery') {
      chargeParcelOnce(deps.db, waitingParcel, requiredExtraFeeAgorot, nowIso);
      chargeParcelOnce(deps.db, missingOrders, validation.extraFeeAgorot, nowIso);
      for (const a of waitingParcel) {
        deps.db
          .update(orders)
          .set({ status: 'ready_for_handover', shippingConsentAt: nowIso, updatedAt: nowIso })
          .where(eq(orders.id, a.id))
          .run();
      }

      deps.db
        .update(consolidationGroups)
        .set({
          status: 'ready_for_collection',
          buyerDelayChoice: params.choice,
          extraShippingConsentAgorot: validation.extraFeeAgorot,
          approvedExtraShippingAt: nowIso,
          dispatchedOrderIdsJson: JSON.stringify(nextDispatched),
          collectionStartedAt,
          collectionExpiresAt,
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    } else {
      // collect_available_now -> arrived items move to free shop_pickup (₪0)
      for (const a of newlyArrived) {
        deps.db
          .update(orders)
          .set({
            status: 'ready_for_handover',
            fulfillmentMethod: 'shop_pickup',
            quotedDeliveryFeeAgorot: 0,
            updatedAt: nowIso,
          })
          .where(eq(orders.id, a.id))
          .run();
      }

      if (evaluated.fulfillmentMethod === 'hub_delivery') chargeParcelOnce(deps.db, missingOrders, requiredExtraFeeAgorot, nowIso);

      deps.db
        .update(consolidationGroups)
        .set({
          status: 'ready_for_collection',
          buyerDelayChoice: params.choice,
          extraShippingConsentAgorot: 0,
          dispatchedOrderIdsJson: JSON.stringify(nextDispatched),
          collectionStartedAt,
          collectionExpiresAt,
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    }

    const updated = deps.db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get()!;
    return { ok: true as const, group: updated };
  });

  return tx.immediate();
}

export function checkCollectionReminders(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  checkoutGroupId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    const group = evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);
    if (!group) {
      return { ok: false as const, status: 404 as const, error: 'المجموعة غير موجودة.' };
    }
    if (!group.collectionStartedAt || group.status !== 'ready_for_collection') {
      return {
        ok: true as const,
        sentNow: [] as number[],
        allSent: JSON.parse(group.remindersSentJson || '[]') as number[],
        records: JSON.parse(group.reminderRecordsJson || '[]') as Array<{
          day: number;
          queuedAt: string;
          deliveryStatus: string;
        }>,
      };
    }

    const alreadySent = JSON.parse(group.remindersSentJson) as number[];
    const existingRecords = JSON.parse(group.reminderRecordsJson || '[]') as Array<{
      day: number;
      queuedAt: string;
      deliveryStatus: string;
    }>;
    const due = computeDueCollectionReminders(new Date(group.collectionStartedAt), now, alreadySent);
    const allSent = [...new Set([...alreadySent, ...due])].sort((a, b) => a - b);
    const nextRecords = [
      ...existingRecords,
      ...due.map((day) => ({ day, queuedAt: nowIso, deliveryStatus: 'queued_in_app' })),
    ];

    if (due.length > 0) {
      for (const day of due) {
        enqueueNotificationEvent(
          deps.sqlite,
          {
            recipientUserId: group.buyerId,
            category: 'orders',
            eventType: 'order_status_changed',
            entityType: 'consolidation_group',
            entityId: checkoutGroupId,
            dedupeKey: `collection_reminder:${checkoutGroupId}:day${day}`,
            titleAr: `تذكير باستلام طلبك (اليوم ${day})`,
            bodyAr: 'طلبك جاهز في المحل وبانتظار استلامك قبل انتهاء مهلة 7 أيام.',
            actionPath: '/cart',
            payload: { checkoutGroupId, day },
          },
          now,
        );
      }
      deps.db
        .update(consolidationGroups)
        .set({
          remindersSentJson: JSON.stringify(allSent),
          reminderRecordsJson: JSON.stringify(nextRecords),
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    }

    return { ok: true as const, sentNow: due, allSent, records: nextRecords };
  });

  return tx.immediate();
}

export function extendCollectionWindow(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  checkoutGroupId: string,
  extraDays: number,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    const group = deps.db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get();
    if (!group || !group.collectionExpiresAt || group.status !== 'ready_for_collection') {
      return { ok: false as const, status: 404 as const, error: 'لا توجد مهلة استلام نشطة لتمديدها.' };
    }

    const baseDate = new Date(group.collectionExpiresAt);
    const extendedIso = new Date(baseDate.getTime() + extraDays * 24 * 60 * 60 * 1000).toISOString();

    deps.db
      .update(consolidationGroups)
      .set({ collectionExpiresAt: extendedIso, updatedAt: nowIso })
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .run();

    return { ok: true as const, collectionExpiresAt: extendedIso };
  });

  return tx.immediate();
}

/**
 * Completes physical handover (shop pickup, hub delivery, or direct courier),
 * enforces strict transition/custody/quoted-freight rules, verifies exact cash match,
 * verifies exact stock & order allocation, and writes immutable ledger & cash records.
 */
