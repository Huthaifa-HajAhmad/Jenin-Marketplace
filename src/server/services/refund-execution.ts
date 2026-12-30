import { getHeldCase } from './held-case';
import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { computeProportionalRefundPlan, type LedgerEntryType, type RefundItemRequest } from '../../domain/settlement/ledger';
import { formatShekels } from '../../shared/arabic/normalize';
import { disputeCases, cashCollectionEvents, disputeHolds, ledgerEntries, orderItems, orders, refundAllocations } from '../db/schema';
import { executorFor } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';
import { enqueueNotificationEvent } from './notification-queue-service';
import type { SettlementServiceDeps } from './settlement-reconciliation';

import { canApplyOrderRefund, invalidateUnpaidSettlementsForSeller, type FullOrderRefundParams, type PartialOrderRefundParams } from './refund-queries';

async function executePlannedOrderRefund(
  deps: SettlementServiceDeps,
  staffId: string,
  orderId: string,
  options: {
    mode: 'partial' | 'remaining_full';
    reason: string;
    items?: RefundItemRequest[];
    principalAgorot?: number;
    deliveryRefundAgorot?: number;
    actualRefundedAgorot?: number;
    releaseDisputeHold: boolean;
    receiptRef?: string;
    idempotencyKey?: string;
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const buildPlan = () => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }

    const guard = canApplyOrderRefund(order);
    if (!guard.ok) {
      return guard;
    }

    const orderCash = deps.db
      .select()
      .from(cashCollectionEvents)
      .where(eq(cashCollectionEvents.orderId, order.id))
      .all();

    const confirmedCollected = orderCash
      .filter((c) => c.eventType === 'shop_receipt' || c.eventType === 'courier_collection')
      .reduce((s, c) => s + c.actualAgorot, 0);
    const alreadyRefundedCash = orderCash
      .filter((c) => c.eventType === 'buyer_refund')
      .reduce((s, c) => s + c.actualAgorot, 0);
    const refundableCashTotal = confirmedCollected - alreadyRefundedCash;

    if (refundableCashTotal <= 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يوجد تحصيل مالي مؤكد قابل للاسترداد على هذا الطلب.',
      };
    }

    const items = deps.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
    const priorAllocations = deps.db
      .select()
      .from(refundAllocations)
      .where(eq(refundAllocations.orderId, order.id))
      .all();

    const priorPrincipalTotal = priorAllocations.reduce((s, a) => s + a.principalAgorot, 0);
    const priorDeliveryTotal = priorAllocations.reduce((s, a) => s + a.deliveryRefundAgorot, 0);
    const remainingPrincipalTotal = Math.max(0, order.subtotalAgorot - priorPrincipalTotal);
    const remainingDeliveryTotal = Math.max(0, order.deliveryFeeAgorot - priorDeliveryTotal);

    const plan =
      options.mode === 'remaining_full'
        ? computeProportionalRefundPlan({
            items,
            orderDeliveryFeeAgorot: order.deliveryFeeAgorot,
            priorAllocations,
            principalAgorot: remainingPrincipalTotal,
            deliveryRefundAgorot: remainingDeliveryTotal,
          })
        : computeProportionalRefundPlan({
            items,
            orderDeliveryFeeAgorot: order.deliveryFeeAgorot,
            priorAllocations,
            itemRequests: options.items,
            principalAgorot: options.principalAgorot,
            deliveryRefundAgorot: options.deliveryRefundAgorot ?? 0,
          });

    if (!plan.ok) {
      return plan;
    }

    const pending = getHeldCase(deps.db, orderId);
    if (order.serviceMode === 'managed' && !pending) {
      return {
        ok: false as const, status: 409 as const,
        error: 'يتطلب استرداد طلب مُدار اتفاق الطرفين أو قراراً من إدارة النزاعات.',
      };
    }
    if (pending && (pending.status === 'appealed' || pending.refundProcessingStatus !== 'pending_cash_refund')) {
      return { ok: false as const, status: 409 as const, error: 'يجب حسم النزاع قبل الاسترداد.' };
    }
    if (pending && (pending.decidedRefundAgorot !== plan.totalCashRefundAgorot || !options.releaseDisputeHold)) {
      return { ok: false as const, status: 409 as const, error: 'يجب تنفيذ مبلغ قرار النزاع كاملاً وفك التعليق.' };
    }
    if (plan.totalCashRefundAgorot > refundableCashTotal) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `قيمة الاسترداد (\u2066${formatShekels(plan.totalCashRefundAgorot)}\u2069) تتجاوز الرصيد المحصّل المتبقي (\u2066${formatShekels(refundableCashTotal)}\u2069).`,
      };
    }

    if (
      options.actualRefundedAgorot !== undefined &&
      options.actualRefundedAgorot !== plan.totalCashRefundAgorot
    ) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `قيمة الاسترداد الفعلي (\u2066${formatShekels(options.actualRefundedAgorot)}\u2069) لا تطابق القيمة المحتسبة (\u2066${formatShekels(plan.totalCashRefundAgorot)}\u2069).`,
      };
    }

    return {
      ok: true as const,
      data: {
        order,
        plan,
        amountAgorot: plan.totalCashRefundAgorot,
        pending,
        remainingAfterAgorot: refundableCashTotal - plan.totalCashRefundAgorot,
      },
    };
  };

  return executorFor(deps.cashProvider)({
    request: options,
    db: deps.db,
    sqlite: deps.sqlite,
    manualReceipt: options.receiptRef ? normalizeReceiptRef(options.receiptRef) : undefined,
    idempotencyKey: options.idempotencyKey,
    operationType: 'buyer_refund',
    entityId: orderId,
    nowIso,
    prepareTx: buildPlan,
    runExternal: async (prep) =>
      options.receiptRef ? { receiptRef: normalizeReceiptRef(options.receiptRef) } : deps.cashProvider.recordBuyerRefund({
        orderId: prep.order.id,
        refundedAgorot: prep.amountAgorot,
      }),
    commitTx: ({ operationId, external }) => {
      const check = buildPlan();
      if (!check.ok) {
        return check;
      }

      const { order, plan, amountAgorot, remainingAfterAgorot } = check.data;
      if (check.data.pending) {
        deps.db.update(disputeCases).set({
          refundProcessingStatus: 'completed', holdReleasedAt: nowIso, updatedAt: nowIso,
        }).where(eq(disputeCases.id, check.data.pending.id)).run();
      }
      const completesFullRefund = plan.isFullRefundComplete;
      const shouldReleaseAllHold = completesFullRefund || options.releaseDisputeHold;
      const nextPaymentStatus = completesFullRefund
        ? ('refunded' as const)
        : ('partially_refunded' as const);

      deps.db
        .update(orders)
        .set({
          paymentStatus: nextPaymentStatus,
          custodyStatus: completesFullRefund ? 'refunded' : order.custodyStatus,
          refundedAt: nowIso,
          isDisputed: shouldReleaseAllHold ? false : order.isDisputed,
          disputeReason: shouldReleaseAllHold ? null : order.disputeReason,
          cancellationType: completesFullRefund ? 'full_refund' : 'partial_refund',
          cancelReason: options.reason,
          updatedAt: nowIso,
        })
        .where(eq(orders.id, order.id))
        .run();

      if (shouldReleaseAllHold) {
        deps.db
          .update(disputeHolds)
          .set({ status: 'released', releasedAt: nowIso })
          .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
          .run();
      }

      const orderEntries = deps.db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.orderId, order.id))
        .all();

      const insertedAllocations = plan.allocations.map((alloc) => {
        const id = `rfa_${crypto.randomUUID()}`;
        deps.db
          .insert(refundAllocations)
          .values({
            id,
            orderId: order.id,
            orderItemId: alloc.orderItemId,
            operationId,
            refundedQty: alloc.refundedQty,
            principalAgorot: alloc.principalAgorot,
            deliveryRefundAgorot: alloc.deliveryRefundAgorot,
            commissionReversedAgorot: alloc.commissionReversedAgorot,
            createdAt: nowIso,
          })
          .run();
        return { id, ...alloc };
      });

      const grossEntry = orderEntries.find((e) => e.entryType === 'order_gross_collected');
      if (grossEntry) {
        const effectiveEligibleAt = grossEntry.eligibleAt > nowIso ? grossEntry.eligibleAt : nowIso;

        const disputeNet = orderEntries
          .filter((e) => e.entryType === 'dispute_hold' || e.entryType === 'dispute_release')
          .reduce((sum, e) => sum + e.amountAgorot, 0);

        if (disputeNet < 0) {
          const lastHold = [...orderEntries]
            .reverse()
            .find((e) => e.entryType === 'dispute_hold');
          const refundedNetSellerImpact =
            plan.totalPrincipalAgorot - plan.totalCommissionReversedAgorot;
          const releaseAmount = shouldReleaseAllHold
            ? -disputeNet
            : Math.min(-disputeNet, Math.max(0, refundedNetSellerImpact));

          if (releaseAmount > 0) {
            deps.db
              .insert(ledgerEntries)
              .values({
                id: `ldg_${crypto.randomUUID()}`,
                sellerId: order.sellerId,
                orderId: order.id,
                entryType: 'dispute_release',
                amountAgorot: releaseAmount,
                eligibleAt: lastHold?.eligibleAt ?? effectiveEligibleAt,
                policySnapshotJson: JSON.stringify({
                  rule: completesFullRefund
                    ? 'Q46_REFUND_RELEASE'
                    : shouldReleaseAllHold
                      ? 'Q46_PARTIAL_REFUND_RELEASE'
                      : 'Q46_PARTIAL_REFUND_HOLD_ADJUSTMENT',
                  reason: options.reason,
                }),
                descriptionAr: `فك تعليق النزاع لإتمام الاسترداد #${order.id.slice(0, 8)}`,
                createdAt: nowIso,
              })
              .run();
          }
        }

        if (plan.totalPrincipalAgorot > 0) {
          const grossReversalType: LedgerEntryType = completesFullRefund
            ? 'full_refund_gross_reversal'
            : 'partial_refund_gross_reversal';
          deps.db
            .insert(ledgerEntries)
            .values({
              id: `ldg_${crypto.randomUUID()}`,
              sellerId: order.sellerId,
              orderId: order.id,
              entryType: grossReversalType,
              amountAgorot: -plan.totalPrincipalAgorot,
              eligibleAt: effectiveEligibleAt,
              policySnapshotJson: JSON.stringify({
                rule: completesFullRefund ? 'FULL_REFUND' : 'PARTIAL_REFUND',
                reason: options.reason,
                operationId,
              }),
              descriptionAr: completesFullRefund
                ? `عكس قيمة طلب مُسترد بالكامل #${order.id.slice(0, 8)}`
                : `عكس جزئي لقيمة طلب مُسترد #${order.id.slice(0, 8)}`,
              createdAt: nowIso,
            })
            .run();
        }

        if (plan.totalCommissionReversedAgorot > 0) {
          const commReversalType: LedgerEntryType = completesFullRefund
            ? 'full_refund_commission_reversal'
            : 'partial_refund_commission_reversal';
          deps.db
            .insert(ledgerEntries)
            .values({
              id: `ldg_${crypto.randomUUID()}`,
              sellerId: order.sellerId,
              orderId: order.id,
              entryType: commReversalType,
              amountAgorot: plan.totalCommissionReversedAgorot,
              eligibleAt: effectiveEligibleAt,
              policySnapshotJson: JSON.stringify({
                rule: completesFullRefund
                  ? 'COMMISSION_REVERSAL_ON_REFUND'
                  : 'PROPORTIONAL_COMMISSION_REVERSAL',
                operationId,
              }),
              descriptionAr: completesFullRefund
                ? `عكس عمولة المنصة على طلب مُسترد #${order.id.slice(0, 8)}`
                : `عكس نسبي لعمولة المنصة على استرداد جزئي #${order.id.slice(0, 8)}`,
              createdAt: nowIso,
            })
            .run();
        }
      }

      invalidateUnpaidSettlementsForSeller(
        deps.db,
        order.sellerId,
        nowIso,
        completesFullRefund
          ? `إلغاء تسوية غير مدفوعة بسبب استرداد الطلب #${order.id.slice(0, 8)}`
          : `إلغاء تسوية غير مدفوعة بسبب استرداد جزئي للطلب #${order.id.slice(0, 8)}`,
      );

      deps.db
        .insert(cashCollectionEvents)
        .values({
          id: `csh_${crypto.randomUUID()}`,
          orderId: order.id,
          operationId,
          eventType: 'buyer_refund',
          custodian: 'shop',
          receiptRef: external.receiptRef,
          receiptKey: canonicalReceiptKey(external.receiptRef),
          paymentChannel: detectPaymentChannel(external.receiptRef),
          expectedAgorot: amountAgorot,
          actualAgorot: amountAgorot,
          deliveryFeeAgorot: plan.totalDeliveryRefundAgorot,
          varianceAgorot: 0,
          recordedById: staffId,
          notes: options.reason,
          createdAt: nowIso,
        })
        .run();

      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: order.buyerId,
        category: 'orders',
        eventType: 'order_status_changed',
        entityType: 'order',
        entityId: order.id,
        dedupeKey: `order_refund:${order.id}:${operationId}:buyer`,
        titleAr: 'تم تسجيل استرداد المبلغ',
        bodyAr: `سُجّل استرداد بقيمة \u2066${formatShekels(amountAgorot)}\u2069 على طلبك. راجع التفاصيل في طلباتي.`,
        actionPath: `/orders?orderId=${order.id}`,
        payload: { orderId: order.id, operationId, paymentStatus: nextPaymentStatus },
      }, now);
      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: order.sellerId,
        category: 'orders',
        eventType: 'order_status_changed',
        entityType: 'order',
        entityId: order.id,
        dedupeKey: `order_refund:${order.id}:${operationId}:seller`,
        titleAr: 'سُجّل استرداد على أحد طلباتك',
        bodyAr: `سُجّل استرداد مالي بقيمة \u2066${formatShekels(amountAgorot)}\u2069 على أحد طلباتك. راجع أثره في كشف الحساب.`,
        actionPath: '/statement',
        payload: { orderId: order.id, operationId, paymentStatus: nextPaymentStatus },
      }, now);

      return {
        ok: true as const,
        orderId: order.id,
        receiptRef: external.receiptRef,
        paymentStatus: nextPaymentStatus,
        refundedAgorot: amountAgorot,
        principalReversedAgorot: plan.totalPrincipalAgorot,
        deliveryRefundAgorot: plan.totalDeliveryRefundAgorot,
        commissionReversedAgorot: plan.totalCommissionReversedAgorot,
        remainingRefundableAgorot: remainingAfterAgorot,
        allocations: insertedAllocations,
      };
    },
  });
}

/**
 * Processes a partial cash refund (by explicit items or order-level principal plus optional delivery)
 * with proportional commission reversal, exact cash match, and automatic upgrade to full refund
 * when all remaining refundable principal and delivery are exhausted.
 */
export async function processPartialOrderRefund(
  deps: SettlementServiceDeps,
  staffId: string,
  orderId: string,
  params: PartialOrderRefundParams,
) {
  return executePlannedOrderRefund(deps, staffId, orderId, {
    mode: 'partial',
    reason: params.reason,
    items: params.items,
    principalAgorot: params.principalAgorot,
    deliveryRefundAgorot: params.deliveryRefundAgorot ?? 0,
    actualRefundedAgorot: params.actualRefundedAgorot,
    releaseDisputeHold: params.releaseDisputeHold ?? true,
    receiptRef: params.receiptRef,
    idempotencyKey: params.idempotencyKey,
  });
}

/**
 * Refunds 100% of remaining refundable principal, delivery fee, and commission on a completed
 * collected or partially_refunded order.
 */
export async function processRemainingFullOrderRefund(
  deps: SettlementServiceDeps,
  staffId: string,
  orderId: string,
  params: FullOrderRefundParams,
) {
  return executePlannedOrderRefund(deps, staffId, orderId, {
    mode: 'remaining_full',
    reason: params.reason,
    actualRefundedAgorot: params.actualRefundedAgorot,
    releaseDisputeHold: true,
    receiptRef: params.receiptRef,
    idempotencyKey: params.idempotencyKey,
  });
}
