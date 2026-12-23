import { and, eq } from 'drizzle-orm';
import { type RefundItemRequest } from '../../domain/settlement/ledger';
import type { AppDb } from '../db/connection';
import { cashCollectionEvents, orderItems, orders, refundAllocations, settlementAllocations, weeklySettlements } from '../db/schema';
import type { SettlementServiceDeps } from './settlement-reconciliation';


export interface PartialOrderRefundParams {
  reason: string;
  items?: RefundItemRequest[];
  principalAgorot?: number;
  deliveryRefundAgorot?: number;
  actualRefundedAgorot?: number;
  releaseDisputeHold?: boolean;
  receiptRef?: string;
  idempotencyKey?: string;
}

export interface FullOrderRefundParams {
  reason: string;
  actualRefundedAgorot?: number;
  receiptRef?: string;
  idempotencyKey?: string;
}

export function invalidateUnpaidSettlementsForSeller(
  db: AppDb,
  sellerId: string,
  nowIso: string,
  reason: string,
): number {
  const readyBatches = db
    .select({ id: weeklySettlements.id })
    .from(weeklySettlements)
    .where(and(eq(weeklySettlements.sellerId, sellerId), eq(weeklySettlements.status, 'ready')))
    .all();

  for (const batch of readyBatches) {
    db.update(weeklySettlements)
      .set({
        status: 'invalidated',
        invalidationReason: reason,
      })
      .where(eq(weeklySettlements.id, batch.id))
      .run();

    db.update(settlementAllocations)
      .set({
        status: 'voided',
        voidedAt: nowIso,
      })
      .where(
        and(
          eq(settlementAllocations.settlementId, batch.id),
          eq(settlementAllocations.status, 'active'),
        ),
      )
      .run();
  }

  return readyBatches.length;
}

export function canApplyOrderRefund(order: {
  status: string;
  custodyStatus: string;
  paymentStatus: string;
}): { ok: true } | { ok: false; status: 409; error: string } {
  if (order.custodyStatus === 'refunded' || order.paymentStatus === 'refunded') {
    return {
      ok: false,
      status: 409,
      error: 'تم رد قيمة هذا الطلب بالكامل مسبقاً.',
    };
  }
  if (
    order.status !== 'completed' ||
    (order.paymentStatus !== 'collected' && order.paymentStatus !== 'partially_refunded')
  ) {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن تسجيل استرداد مالي لطلب لم يكتمل تحصيله من المشتري.',
    };
  }
  return { ok: true };
}

export function getOrderRefundSummary(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  orderId: string,
) {
  const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) {
    return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
  }

  const items = deps.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
  const allocations = deps.db
    .select()
    .from(refundAllocations)
    .where(eq(refundAllocations.orderId, order.id))
    .all();
  const orderCash = deps.db
    .select()
    .from(cashCollectionEvents)
    .where(eq(cashCollectionEvents.orderId, order.id))
    .all();

  const collectedAgorot = orderCash
    .filter((c) => c.eventType === 'shop_receipt' || c.eventType === 'courier_collection')
    .reduce((s, c) => s + c.actualAgorot, 0);
  const alreadyRefundedCashAgorot = orderCash
    .filter((c) => c.eventType === 'buyer_refund')
    .reduce((s, c) => s + c.actualAgorot, 0);

  const byItem = new Map<string, { qty: number; principal: number; commission: number }>();
  let alreadyRefundedPrincipalAgorot = 0;
  let alreadyRefundedDeliveryAgorot = 0;
  let alreadyReversedCommissionAgorot = 0;

  for (const alloc of allocations) {
    alreadyRefundedPrincipalAgorot += alloc.principalAgorot;
    alreadyRefundedDeliveryAgorot += alloc.deliveryRefundAgorot;
    alreadyReversedCommissionAgorot += alloc.commissionReversedAgorot;
    const cur = byItem.get(alloc.orderItemId) ?? { qty: 0, principal: 0, commission: 0 };
    cur.qty += alloc.refundedQty;
    cur.principal += alloc.principalAgorot;
    cur.commission += alloc.commissionReversedAgorot;
    byItem.set(alloc.orderItemId, cur);
  }

  return {
    ok: true as const,
    orderId: order.id,
    status: order.status,
    paymentStatus: order.paymentStatus,
    custodyStatus: order.custodyStatus,
    isDisputed: order.isDisputed,
    collectedAgorot,
    alreadyRefundedCashAgorot,
    remainingRefundableCashAgorot: Math.max(0, collectedAgorot - alreadyRefundedCashAgorot),
    subtotalAgorot: order.subtotalAgorot,
    alreadyRefundedPrincipalAgorot,
    remainingPrincipalAgorot: Math.max(0, order.subtotalAgorot - alreadyRefundedPrincipalAgorot),
    deliveryFeeAgorot: order.deliveryFeeAgorot,
    alreadyRefundedDeliveryAgorot,
    remainingDeliveryAgorot: Math.max(0, order.deliveryFeeAgorot - alreadyRefundedDeliveryAgorot),
    commissionAgorot: order.commissionAgorot,
    alreadyReversedCommissionAgorot,
    remainingCommissionAgorot: Math.max(0, order.commissionAgorot - alreadyReversedCommissionAgorot),
    items: items.map((it) => {
      const used = byItem.get(it.id) ?? { qty: 0, principal: 0, commission: 0 };
      return {
        orderItemId: it.id,
        titleArSnapshot: it.titleArSnapshot,
        quantity: it.quantity,
        unitPriceAgorot: it.unitPriceAgorot,
        lineTotalAgorot: it.lineTotalAgorot,
        commissionAgorot: it.commissionAgorot,
        refundedQty: used.qty,
        remainingQty: Math.max(0, it.quantity - used.qty),
        refundedPrincipalAgorot: used.principal,
        remainingPrincipalAgorot: Math.max(0, it.lineTotalAgorot - used.principal),
        reversedCommissionAgorot: used.commission,
        remainingCommissionAgorot: Math.max(0, it.commissionAgorot - used.commission),
      };
    }),
    allocations,
  };
}
