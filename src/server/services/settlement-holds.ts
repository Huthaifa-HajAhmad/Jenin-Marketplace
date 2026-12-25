import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { disputeHolds, ledgerEntries, orders, settlementAllocations } from '../db/schema';
import { invalidateUnpaidSettlementsForSeller, processRemainingFullOrderRefund } from './refund-service';

export { invalidateUnpaidSettlementsForSeller };

import { type SettlementServiceDeps } from './settlement-reconciliation';

export function placeOrderDisputeHold(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  actorId: string,
  role: string,
  orderId: string,
  reason: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }
    const isStaff = role === 'staff' || role === 'admin';
    if (!isStaff && order.buyerId !== actorId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية فتح نزاع على هذا الطلب.' };
    }
    if (order.custodyStatus === 'refunded' || order.paymentStatus === 'refunded' || order.status === 'cancelled') {
      return { ok: false as const, status: 409 as const, error: 'الطلب ملغى أو مُسترد مسبقاً.' };
    }
    if (
      order.status !== 'completed' ||
      (order.paymentStatus !== 'collected' && order.paymentStatus !== 'partially_refunded')
    ) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يمكن وضع تعليق تسوية على طلب لم يكتمل تحصيله بعد.',
      };
    }
    if (order.isDisputed) {
      return { ok: false as const, status: 409 as const, error: 'يوجد تعليق نزاع نشط على هذا الطلب.' };
    }

    deps.db
      .update(orders)
      .set({ isDisputed: true, disputeReason: reason, updatedAt: nowIso })
      .where(eq(orders.id, order.id))
      .run();

    const orderEntries = deps.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.orderId, order.id))
      .all();

    const grossEntry = orderEntries.find((e) => e.entryType === 'order_gross_collected');
    let heldAmount = 0;
    if (grossEntry) {
      const orderNet = orderEntries.reduce((sum, e) => sum + e.amountAgorot, 0);
      if (orderNet > 0) {
        heldAmount = orderNet;
        const holdEligibleAt = grossEntry.eligibleAt > nowIso ? grossEntry.eligibleAt : nowIso;
        deps.db
          .insert(disputeHolds)
          .values({
            id: `dhl_${crypto.randomUUID()}`,
            orderId: order.id,
            sellerId: order.sellerId,
            openedById: actorId,
            amountAgorot: orderNet,
            reason,
            status: 'active',
            openedAt: nowIso,
          })
          .run();

        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: order.sellerId,
            orderId: order.id,
            entryType: 'dispute_hold',
            amountAgorot: -orderNet,
            eligibleAt: holdEligibleAt,
            policySnapshotJson: JSON.stringify({ rule: 'Q26/Q46', reason }),
            descriptionAr: `تعليق مبلغ نزاع للطلب #${order.id.slice(0, 8)}`,
            createdAt: nowIso,
          })
          .run();
      }
    }

    // A prepared payout is not affected while this order was never part of a payout. If the order was
    // already paid out, the hold lowers the seller's balance, so the prepared amount is too high now.
    // It is cancelled, and the next settlement subtracts the held amount.
    const isInBatch = deps.db.select({ id: settlementAllocations.id }).from(settlementAllocations)
      .innerJoin(ledgerEntries, eq(ledgerEntries.id, settlementAllocations.ledgerEntryId))
      .where(and(eq(ledgerEntries.orderId, order.id), eq(settlementAllocations.status, 'active'))).get();
    const invalidatedBatches = isInBatch
      ? invalidateUnpaidSettlementsForSeller(
          deps.db,
          order.sellerId,
          nowIso,
          `إلغاء تسوية غير مدفوعة لفتح نزاع على الطلب #${order.id.slice(0, 8)}`,
        )
      : 0;

    return {
      ok: true as const,
      orderId: order.id,
      isDisputed: true,
      heldAmountAgorot: heldAmount,
      invalidatedBatches,
    };
  });

  return tx.immediate();
}

/**
 * Releases an active dispute hold when a dispute is resolved without a refund,
 * restoring the held net proceeds into the seller's append-only ledger.
 */
export function releaseOrderDisputeHold(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  orderId: string,
  reason = 'حل النزاع دون استرداد مالي',
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }
    if (
      order.custodyStatus === 'refunded' ||
      order.paymentStatus === 'refunded' ||
      order.status === 'cancelled'
    ) {
      return { ok: false as const, status: 409 as const, error: 'الطلب ملغى أو مُسترد مسبقاً.' };
    }

    const activeHolds = deps.db
      .select()
      .from(disputeHolds)
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .all();

    if (!order.isDisputed && activeHolds.length === 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يوجد تعليق نزاع نشط على هذا الطلب.',
      };
    }

    deps.db
      .update(orders)
      .set({ isDisputed: false, disputeReason: null, updatedAt: nowIso })
      .where(eq(orders.id, order.id))
      .run();

    deps.db
      .update(disputeHolds)
      .set({ status: 'released', releasedAt: nowIso })
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .run();

    const orderEntries = deps.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.orderId, order.id))
      .all();

    const grossEntry = orderEntries.find((e) => e.entryType === 'order_gross_collected');
    const disputeNet = orderEntries
      .filter((e) => e.entryType === 'dispute_hold' || e.entryType === 'dispute_release')
      .reduce((sum, e) => sum + e.amountAgorot, 0);

    let releasedAmountAgorot = 0;
    if (disputeNet < 0) {
      releasedAmountAgorot = -disputeNet;
      const lastHold = [...orderEntries]
        .reverse()
        .find((e) => e.entryType === 'dispute_hold');
      const releaseEligibleAt =
        lastHold?.eligibleAt ??
        (grossEntry && grossEntry.eligibleAt > nowIso ? grossEntry.eligibleAt : nowIso);

      deps.db
        .insert(ledgerEntries)
        .values({
          id: `ldg_${crypto.randomUUID()}`,
          sellerId: order.sellerId,
          orderId: order.id,
          entryType: 'dispute_release',
          amountAgorot: releasedAmountAgorot,
          eligibleAt: releaseEligibleAt,
          policySnapshotJson: JSON.stringify({ rule: 'Q46_NONREFUND_RELEASE', reason }),
          descriptionAr: `فك تعليق نزاع للطلب #${order.id.slice(0, 8)}`,
          createdAt: nowIso,
        })
        .run();
    }

    return {
      ok: true as const,
      orderId: order.id,
      isDisputed: false,
      releasedAmountAgorot,
    };
  });

  return tx.immediate();
}

/**
 * Processes a full (or remaining full after prior partial refunds) cash refund ONLY on completed
 * orders with confirmed buyer collection, requiring exact cash match against remaining refundable
 * principal + delivery, writing per-item refund_allocations, reversing commissions, and
 * invalidating unpaid settlements.
 */
export async function processFullOrderRefund(
  deps: SettlementServiceDeps,
  staffId: string,
  orderId: string,
  params: { reason: string; receiptRef?: string; actualRefundedAgorot?: number; idempotencyKey?: string },
) {
  return processRemainingFullOrderRefund(deps, staffId, orderId, params);
}
