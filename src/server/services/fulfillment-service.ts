import { getHeldCase } from './held-case';
import { placeOrderDisputeHold } from './settlement-service';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { eq, inArray } from 'drizzle-orm';
import {
  DEFAULT_PARCEL_DELIVERY_FEE_AGOROT,
  computeCollectionDeadline,
  computeConsolidationDeadline,
  computeDueCollectionReminders,
  validateDelayChoice,
  type BuyerDelayChoice,
} from '../../domain/orders/consolidation';
import {
  canArriveAtHub,
  canCompleteHandover,
} from '../../domain/orders/state-machine';
import { MANAGED_MIN_ESTIMATE_AGOROT } from '../../domain/pricing/fees';
import { computeReturnWindowHours } from '../../domain/settlement/ledger';
import { formatShekels } from '../../shared/arabic/normalize';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import {
  cashCollectionEvents,
  consolidationGroups,
  ledgerEntries,
  listingVariants,
  listings,
  orderItems,
  orders,
  users,
} from '../db/schema';
import { enqueueNotificationEvent } from './notification-queue-service';
import { executorFor } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';

export interface FulfillmentServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  cashProvider: CashCollectionProvider;
  now?: () => Date;
  returnWindowHours?: number;
  defaultParcelDeliveryFeeAgorot?: number;
}

export function ensureConsolidationGroup(
  db: AppDb,
  params: {
    checkoutGroupId: string;
    buyerId: string;
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
    nowIso: string;
  },
) {
  const existing = db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, params.checkoutGroupId))
    .get();
  if (existing) return existing;

  db.insert(consolidationGroups)
    .values({
      checkoutGroupId: params.checkoutGroupId,
      buyerId: params.buyerId,
      fulfillmentMethod: params.fulfillmentMethod,
      status: 'waiting_arrivals',
      remindersSentJson: '[]',
      reminderRecordsJson: '[]',
      dispatchedOrderIdsJson: '[]',
      extraShippingConsentAgorot: 0,
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    })
    .run();

  return db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, params.checkoutGroupId))
    .get()!;
}

/**
 * Deterministically evaluates and updates a consolidation group's state based on all
 * current sibling orders and elapsed deadlines, safe to run repeatedly on views/events.
 */
export function evaluateConsolidationGroupStatus(
  db: AppDb,
  checkoutGroupId: string,
  now: Date,
) {
  const nowIso = now.toISOString();
  const group = db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
    .get();
  if (!group) return null;

  const groupOrders = db
    .select()
    .from(orders)
    .where(eq(orders.checkoutGroupId, checkoutGroupId))
    .all();

  const nonCancelled = groupOrders.filter((o) => o.status !== 'cancelled');
  if (nonCancelled.length === 0) {
    return group;
  }

  const pendingOrders = nonCancelled.filter((o) => o.status !== 'completed');
  if (pendingOrders.length === 0) {
    if (group.status !== 'completed') {
      db.update(consolidationGroups)
        .set({ status: 'completed', updatedAt: nowIso })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    }
    return db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get()!;
  }

  const dispatchedIds = JSON.parse(group.dispatchedOrderIdsJson || '[]') as string[];
  const hasCompletedPreviousBatch = nonCancelled.some(
    (o) => o.status === 'completed' && dispatchedIds.includes(o.id),
  );

  const pendingHubOrders = pendingOrders.filter((o) => o.fulfillmentMethod !== 'direct_courier');
  const allPendingReadyAtHub =
    pendingHubOrders.length > 0 && pendingHubOrders.every((o) => o.custodyStatus === 'at_hub');

  if (pendingHubOrders.length === pendingOrders.length && allPendingReadyAtHub) {
    for (const s of pendingOrders) {
      if (s.status !== 'ready_for_handover') {
        db.update(orders)
          .set({ status: 'ready_for_handover', updatedAt: nowIso })
          .where(eq(orders.id, s.id))
          .run();
      }
    }

    const needFreshCollectionClock =
      group.collectionStartedAt === null ||
      (group.status !== 'ready_for_collection' && hasCompletedPreviousBatch);

    const collectionStartedAt = needFreshCollectionClock ? nowIso : group.collectionStartedAt;
    const collectionExpiresAt = needFreshCollectionClock
      ? computeCollectionDeadline(now)
      : group.collectionExpiresAt;

    const resetReminders = needFreshCollectionClock && hasCompletedPreviousBatch;

    db.update(consolidationGroups)
      .set({
        status: 'ready_for_collection',
        collectionStartedAt,
        collectionExpiresAt,
        ...(resetReminders ? { remindersSentJson: '[]', reminderRecordsJson: '[]' } : {}),
        updatedAt: nowIso,
      })
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .run();

    return db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get()!;
  }

  const anySellerOverdue = pendingOrders.some(
    (o) =>
      o.custodyStatus === 'with_seller' &&
      (o.readyByAt <= nowIso || (!o.confirmedAt && o.confirmByAt <= nowIso)),
  );
  const consolidationExpired =
    group.consolidationExpiresAt !== null && group.consolidationExpiresAt <= nowIso;

  if (
    (anySellerOverdue || consolidationExpired) &&
    (group.buyerDelayChoice !== 'wait' || consolidationExpired)
  ) {
    if (group.status !== 'delayed_buyer_choice') {
      db.update(consolidationGroups)
        .set({ status: 'delayed_buyer_choice', updatedAt: nowIso })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    }
  }

  return db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
    .get()!;
}

/**
 * Staff records a managed listing intake (Q41): requires >= ₪30 estimated value,
 * activates listing, records managed_intake_at, and marks all its variants inspected.
 */
export function recordManagedIntake(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  listingId: string,
  params?: { estimatedValueAgorot?: number; note?: string },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
    if (!listing) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }
    if (listing.serviceMode !== 'managed') {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'هذا الإعلان ليس ضمن خدمة «خلّيها علينا».',
      };
    }

    const estimate = params?.estimatedValueAgorot ?? listing.estimatedValueAgorot ?? listing.priceAgorot;
    if (estimate < MANAGED_MIN_ESTIMATE_AGOROT) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'القيمة التقديرية للقطعة في خدمة «خلّيها علينا» يجب أن تكون \u2066₪30\u2069 على الأقل.',
      };
    }

    deps.db
      .update(listings)
      .set({
        estimatedValueAgorot: estimate,
        moderationStatus: 'active',
        archiveReason: null,
        managedIntakeAt: nowIso,
        isInspected: true,
        moderationNote: params?.note ?? 'تم استلام وفحص القطعة ضمن خدمة خلّيها علينا.',
        updatedAt: nowIso,
      })
      .where(eq(listings.id, listing.id))
      .run();

    deps.db
      .update(listingVariants)
      .set({ isInspected: true })
      .where(eq(listingVariants.listingId, listing.id))
      .run();

    return {
      ok: true as const,
      listingId: listing.id,
      moderationStatus: 'active' as const,
      managedIntakeAt: nowIso,
    };
  });

  return tx.immediate();
}

/**
 * Marks a confirmed seller order as arrived at the Jenin hub (strict state transition guard).
 * Starts the 7-day consolidation clock on the first arrival without resetting it later.
 */
export function markOrderArrivedAtHub(deps: Omit<FulfillmentServiceDeps, 'cashProvider'>, orderId: string) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }

    const guard = canArriveAtHub({
      status: order.status,
      custodyStatus: order.custodyStatus,
      paymentStatus: order.paymentStatus,
      fulfillmentMethod: order.fulfillmentMethod,
      quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    });
    if (!guard.ok) {
      return guard;
    }

    deps.db
      .update(orders)
      .set({
        custodyStatus: 'at_hub',
        arrivedAtHubAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, order.id))
      .run();

    const group = ensureConsolidationGroup(deps.db, {
      checkoutGroupId: order.checkoutGroupId,
      buyerId: order.buyerId,
      fulfillmentMethod: order.fulfillmentMethod,
      nowIso,
    });

    if (!group.consolidationStartedAt) {
      deps.db
        .update(consolidationGroups)
        .set({
          consolidationStartedAt: nowIso,
          consolidationExpiresAt: computeConsolidationDeadline(now),
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, group.checkoutGroupId))
        .run();
    }

    const updatedGroup = evaluateConsolidationGroupStatus(
      deps.db,
      group.checkoutGroupId,
      now,
    )!;
    return { ok: true as const, group: updatedGroup };
  });

  return tx.immediate();
}

export function getConsolidationGroupView(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  viewerId: string,
  role: string,
  checkoutGroupId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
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

    const isStaff = role === 'staff' || role === 'admin';
    const buyerId = groupOrders[0]!.buyerId;
    if (!isStaff && buyerId !== viewerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية عرض هذه المجموعة.' };
    }

    const evaluatedGroup = evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);
    const refreshedOrders = deps.db
      .select()
      .from(orders)
      .where(eq(orders.checkoutGroupId, checkoutGroupId))
      .all();

    return {
      ok: true as const,
      group: evaluatedGroup,
      orders: refreshedOrders,
      defaultParcelDeliveryFeeAgorot: requiredExtraFeeAgorot,
    };
  });

  return tx.immediate();
}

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

    if (params.choice === 'cancel_missing') {
      for (const m of missingOrders) {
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
            cancelledAt: nowIso,
            cancellationType: 'buyer_delay_cancel',
            cancelReason: 'إلغاء المشتري للجزء المتأخر دون غرامة',
            updatedAt: nowIso,
          })
          .where(eq(orders.id, m.id))
          .run();
      }

      const collectionStartedAt = evaluated.collectionStartedAt ?? nowIso;
      const collectionExpiresAt = evaluated.collectionExpiresAt ?? computeCollectionDeadline(now);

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
          status: arrivedOrders.length > 0 ? 'ready_for_collection' : 'completed',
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

    if (arrivedOrders.length === 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا توجد قطع واصلة للمركز لشحنها أو استلامها الآن.',
      };
    }

    const collectionStartedAt = nowIso;
    const collectionExpiresAt = computeCollectionDeadline(now);

    if (params.choice === 'split_delivery') {
      const prevDispatched = JSON.parse(evaluated.dispatchedOrderIdsJson || '[]') as string[];
      const nextDispatched = [...new Set([...prevDispatched, ...arrivedOrders.map((a) => a.id)])];

      const arrivedFeeSum = arrivedOrders.reduce((s, a) => s + a.quotedDeliveryFeeAgorot, 0);
      arrivedOrders.forEach((a, idx) => {
        const nextFee =
          arrivedFeeSum === 0 && idx === 0 ? requiredExtraFeeAgorot : a.quotedDeliveryFeeAgorot;
        deps.db
          .update(orders)
          .set({
            status: 'ready_for_handover',
            quotedDeliveryFeeAgorot: nextFee,
            shippingConsentAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(orders.id, a.id))
          .run();
      });

      // Ensure the remaining delayed batch carries the single parcel fee regardless of original bucket order
      const missingFeeSum = missingOrders.reduce((s, m) => s + m.quotedDeliveryFeeAgorot, 0);
      if (missingOrders.length > 0 && missingFeeSum === 0) {
        const delayedTarget = missingOrders[0]!;
        deps.db
          .update(orders)
          .set({
            quotedDeliveryFeeAgorot: validation.extraFeeAgorot,
            shippingConsentAt: nowIso,
            updatedAt: nowIso,
          })
          .where(eq(orders.id, delayedTarget.id))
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
      const prevDispatched = JSON.parse(evaluated.dispatchedOrderIdsJson || '[]') as string[];
      const nextDispatched = [...new Set([...prevDispatched, ...arrivedOrders.map((a) => a.id)])];

      for (const a of arrivedOrders) {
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

      if (missingOrders.length > 0 && evaluated.fulfillmentMethod === 'hub_delivery') {
        const firstMissing = missingOrders[0]!;
        if (firstMissing.quotedDeliveryFeeAgorot === 0) {
          deps.db
            .update(orders)
            .set({
              quotedDeliveryFeeAgorot: requiredExtraFeeAgorot,
              shippingConsentAt: nowIso,
              updatedAt: nowIso,
            })
            .where(eq(orders.id, firstMissing.id))
            .run();
        }
      }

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
export async function completeOrderHandover(
  deps: FulfillmentServiceDeps,
  staffId: string,
  orderId: string,
  params: {
    custodian: 'shop' | 'courier';
    actualCollectedAgorot: number;
    deliveryFeeAgorot: number;
    inboundCostAgorot?: number;
    receiptRef?: string;
    notes?: string;
    idempotencyKey?: string;
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const inboundCost = Math.max(0, Math.trunc(params.inboundCostAgorot ?? 0));

  const validateHandoverPreconditions = () => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }

    const guard = canCompleteHandover(
      {
        status: order.status,
        custodyStatus: order.custodyStatus,
        paymentStatus: order.paymentStatus,
        fulfillmentMethod: order.fulfillmentMethod,
        quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
      },
      { custodian: params.custodian, deliveryFeeAgorot: params.deliveryFeeAgorot },
    );
    if (!guard.ok) {
      return guard;
    }

    const expectedTotal = order.subtotalAgorot + order.quotedDeliveryFeeAgorot;
    const variance = params.actualCollectedAgorot - expectedTotal;
    if (variance !== 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `يوجد فرق غير مفسّر في التحصيل (\u2066${formatShekels(variance)}\u2069). يجب مطابقة المقبوض (\u2066${formatShekels(expectedTotal)}\u2069) قبل إتمام التسليم.`,
      };
    }

    const items = deps.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
    for (const item of items) {
      const variant = deps.db
        .select()
        .from(listingVariants)
        .where(eq(listingVariants.id, item.variantId))
        .get();
      if (!variant || variant.physicalStock < item.quantity) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `المخزون الفعلي للقطعة (${item.titleArSnapshot}) أقل من الكمية المطلوبة للتسليم.`,
        };
      }
      const activeAlloc = deps.sqlite
        .prepare(
          `SELECT id FROM inventory_reservations
           WHERE order_id = ? AND variant_id = ? AND kind = 'order_allocation' AND status = 'active' AND qty = ?
           LIMIT 1`,
        )
        .get(order.id, item.variantId, item.quantity) as { id: string } | undefined;
      if (!activeAlloc) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'حجز الطلب المخزني غير مكتمل أو تم تحريره مسبقاً.',
        };
      }
    }

    return {
      ok: true as const,
      data: {
        order,
        items,
        amountAgorot: expectedTotal,
      },
    };
  };

  return executorFor(deps.cashProvider)({
    request: params,
    manualReceipt: params?.receiptRef ? normalizeReceiptRef(params.receiptRef) : undefined,
    db: deps.db,
    sqlite: deps.sqlite,
    idempotencyKey: params.idempotencyKey,
    operationType: 'order_collection',
    entityId: orderId,
    nowIso,
    prepareTx: validateHandoverPreconditions,
    runExternal: async (prep) =>
      params.receiptRef?.trim()
        ? { receiptRef: normalizeReceiptRef(params.receiptRef) }
        : deps.cashProvider.recordCollection({
            orderId: prep.order.id,
            custodian: params.custodian,
            expectedAgorot: prep.amountAgorot,
            actualCollectedAgorot: params.actualCollectedAgorot,
          }),
    commitTx: ({ operationId, external }) => {
      const recheck = validateHandoverPreconditions();
      if (!recheck.ok) {
        return recheck;
      }

      const { order, items, amountAgorot: expectedTotal } = recheck.data;
      const returnHours = deps.returnWindowHours ?? order.returnWindowHours ?? computeReturnWindowHours(order.sellerChannel);
      const eligibleAt = new Date(now.getTime() + returnHours * 60 * 60 * 1000).toISOString();

      for (const item of items) {
        const deducted = deps.sqlite
          .prepare(
            `UPDATE listing_variants
             SET physical_stock = physical_stock - ?
             WHERE id = ? AND physical_stock >= ?`,
          )
          .run(item.quantity, item.variantId, item.quantity);
        if (deducted.changes !== 1) {
          throw new Error(`Stock deduction inconsistency for variant ${item.variantId}`);
        }
      }

      const converted = deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'converted', updated_at = ?
           WHERE order_id = ? AND kind = 'order_allocation' AND status = 'active'`,
        )
        .run(nowIso, order.id);
      if (converted.changes !== items.length) {
        throw new Error(`Allocation conversion mismatch for order ${order.id}`);
      }

      const orderCommission =
        items.length > 0 ? items.reduce((s, it) => s + it.commissionAgorot, 0) : order.commissionAgorot;
      const nextProceeds = order.subtotalAgorot - orderCommission - inboundCost;

      deps.db
        .update(orders)
        .set({
          status: 'completed',
          custodyStatus: 'handed_over',
          paymentStatus: 'collected',
          handedOverAt: nowIso,
          deliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
          inboundCostAgorot: inboundCost,
          commissionAgorot: orderCommission,
          sellerProceedsAgorot: nextProceeds,
          updatedAt: nowIso,
        })
        .where(eq(orders.id, order.id))
        .run();

      const seller = deps.db.select().from(users).where(eq(users.id, order.sellerId)).get();
      if (seller) {
        deps.db
          .update(users)
          .set({ completedSalesCount: seller.completedSalesCount + 1 })
          .where(eq(users.id, seller.id))
          .run();
      }

      deps.db
        .insert(cashCollectionEvents)
        .values({
          id: `csh_${crypto.randomUUID()}`,
          orderId: order.id,
          operationId,
          eventType: params.custodian === 'shop' ? 'shop_receipt' : 'courier_collection',
          custodian: params.custodian,
          receiptRef: external.receiptRef,
          receiptKey: canonicalReceiptKey(external.receiptRef),
          paymentChannel: detectPaymentChannel(external.receiptRef),
          expectedAgorot: expectedTotal,
          actualAgorot: params.actualCollectedAgorot,
          deliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
          varianceAgorot: 0,
          recordedById: staffId,
          notes: params.notes ?? null,
          createdAt: nowIso,
        })
        .run();

      const policySnapshot = JSON.stringify({
        sellerChannel: order.sellerChannel,
        serviceMode: order.serviceMode,
        commissionRateBps: order.commissionRateBps,
        returnPolicyCode: order.returnPolicyCode,
        returnWindowHours: returnHours,
      });

      deps.db
        .insert(ledgerEntries)
        .values({
          id: `ldg_${crypto.randomUUID()}`,
          sellerId: order.sellerId,
          orderId: order.id,
          entryType: 'order_gross_collected',
          amountAgorot: order.subtotalAgorot,
          eligibleAt,
          policySnapshotJson: policySnapshot,
          descriptionAr: `تحصيل قيمة طلب مكتمل #${order.id.slice(0, 8)}`,
          createdAt: nowIso,
        })
        .run();

      if (orderCommission > 0) {
        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: order.sellerId,
            orderId: order.id,
            entryType: 'platform_commission',
            amountAgorot: -orderCommission,
            eligibleAt,
            policySnapshotJson: policySnapshot,
            descriptionAr:
              order.serviceMode === 'managed'
                ? 'عمولة خدمة «خلّيها علينا» شاملة الفحص (20%)'
                : 'عمولة البيع القياسية (5%)',
            createdAt: nowIso,
          })
          .run();
      }

      if (inboundCost > 0) {
        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: order.sellerId,
            orderId: order.id,
            entryType: 'inbound_transport_deduction',
            amountAgorot: -inboundCost,
            eligibleAt,
            policySnapshotJson: policySnapshot,
            descriptionAr: 'خصم تكلفة النقل الوارد المتفق عليها',
            createdAt: nowIso,
          })
          .run();
      }

      const complaint = getHeldCase(deps.db, order.id);
      if (complaint) {
        const hold = placeOrderDisputeHold(deps, staffId, 'staff', order.id, 'شكوى قائمة عند التسليم');
        if (!hold.ok) return hold;
      }
      evaluateConsolidationGroupStatus(deps.db, order.checkoutGroupId, now);

      return {
        ok: true as const,
        orderId: order.id,
        receiptRef: external.receiptRef,
        eligibleAt,
        sellerProceedsAgorot: nextProceeds,
      };
    },
  });
}

export function listAdminOrders(deps: Omit<FulfillmentServiceDeps, 'cashProvider'>) {
  const orderRows = deps.db.select().from(orders).all();
  if (orderRows.length === 0) return [];
  const items = deps.db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderRows.map((o) => o.id)))
    .all();

  const itemMap = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemMap.get(it.orderId) ?? [];
    arr.push(it);
    itemMap.set(it.orderId, arr);
  }

  return orderRows
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((o) => ({ ...o, items: itemMap.get(o.id) ?? [] }));
}
