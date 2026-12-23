import { formatShekels } from '../../shared/arabic/normalize';
import type { SellerChannel } from '../pricing/fees';

export const DEFAULT_MERCHANT_RETURN_WINDOW_HOURS = 48;
export const DEFAULT_PERSONAL_RETURN_WINDOW_HOURS = 24;

export type LedgerEntryType =
  | 'order_gross_collected'
  | 'platform_commission'
  | 'inspection_fee_seller'
  | 'inbound_transport_deduction'
  | 'dispute_hold'
  | 'dispute_release'
  | 'full_refund_gross_reversal'
  | 'full_refund_commission_reversal'
  | 'partial_refund_gross_reversal'
  | 'partial_refund_commission_reversal'
  | 'payout_disbursed';

export type PayoutMethod = 'cash_shop' | 'bank_transfer';

export interface LedgerEntryRecord {
  id: string;
  sellerId: string;
  orderId: string | null;
  inspectionId: string | null;
  settlementId: string | null;
  entryType: LedgerEntryType;
  amountAgorot: number;
  eligibleAt: string;
  descriptionAr: string;
  createdAt: string;
}

export interface SellerStatementSummary {
  cutoffIso: string;
  grossRecordedAgorot: number;
  refundedAgorot: number;
  pendingEligibilityAgorot: number;
  disputedHeldAgorot: number;
  eligibleSalesGrossAgorot: number;
  commissionNetAgorot: number;
  inspectionDeductionsAgorot: number;
  inboundDeductionsAgorot: number;
  alreadyPaidOutAgorot: number;
  rawEligibleNetAgorot: number;
  eligiblePayableAgorot: number;
  recoverableFromSellerAgorot: number;
  reconciliationDiffAgorot: number;
}

export interface ReconciliationIssue {
  code:
    | 'UNEXPLAINED_CASH_VARIANCE'
    | 'ORDER_ITEM_SUBTOTAL_MISMATCH'
    | 'ORDER_ITEM_COMMISSION_MISMATCH'
    | 'MISSING_OR_MISMATCHED_COLLECTION'
    | 'ORDER_GROSS_LEDGER_MISMATCH'
    | 'ORDER_COMMISSION_LEDGER_MISMATCH'
    | 'ORPHAN_ORDER_LEDGER_ENTRY'
    | 'REFUND_EXCEEDS_COLLECTED'
    | 'REFUND_ALLOCATION_MISMATCH'
    | 'SETTLEMENT_PAYOUT_MISMATCH'
    | 'SETTLEMENT_LEDGER_MISMATCH'
    | 'DISPUTED_OR_REFUNDED_IN_READY_BATCH'
    | 'STATEMENT_PARTITION_MISMATCH';
  entityType: 'order' | 'settlement' | 'cash_event' | 'ledger';
  entityId: string;
  diffAgorot: number;
  detail: string;
}

export interface ReconciliationInput {
  cutoffIso: string;
  orders: ReadonlyArray<{
    id: string;
    status: string;
    paymentStatus: string;
    custodyStatus: string;
    subtotalAgorot: number;
    deliveryFeeAgorot: number;
    commissionAgorot: number;
    isDisputed: boolean;
  }>;
  orderItems: ReadonlyArray<{
    id: string;
    orderId: string;
    lineTotalAgorot: number;
    commissionAgorot: number;
  }>;
  cashEvents: ReadonlyArray<{
    id: string;
    orderId: string | null;
    settlementId: string | null;
    eventType: string;
    expectedAgorot: number;
    actualAgorot: number;
    varianceAgorot: number;
  }>;
  ledgerEntries: readonly LedgerEntryRecord[];
  refundAllocations: ReadonlyArray<{
    id: string;
    orderId: string;
    orderItemId?: string;
    principalAgorot: number;
    deliveryRefundAgorot: number;
    commissionReversedAgorot: number;
  }>;
  settlements: ReadonlyArray<{
    id: string;
    status: string;
    payableAgorot: number;
    transferFeeAgorot: number;
    netDisbursedAgorot: number;
  }>;
  activeSettlementAllocations: ReadonlyArray<{
    settlementId: string;
    ledgerEntryId: string;
  }>;
}

export interface ReconciliationResult {
  ok: boolean;
  reconciliationDiffAgorot: number;
  issues: ReconciliationIssue[];
}

export interface RefundableOrderItem {
  id: string;
  quantity: number;
  unitPriceAgorot: number;
  lineTotalAgorot: number;
  commissionAgorot: number;
}

export interface PriorRefundAllocation {
  orderItemId: string;
  refundedQty: number;
  principalAgorot: number;
  deliveryRefundAgorot: number;
  commissionReversedAgorot: number;
}

export interface RefundItemRequest {
  orderItemId: string;
  refundedQty?: number;
  principalAgorot?: number;
}

export interface ComputedRefundAllocation {
  orderItemId: string;
  refundedQty: number;
  principalAgorot: number;
  deliveryRefundAgorot: number;
  commissionReversedAgorot: number;
}

export interface ProportionalRefundPlanInput {
  items: readonly RefundableOrderItem[];
  orderDeliveryFeeAgorot: number;
  priorAllocations: readonly PriorRefundAllocation[];
  itemRequests?: readonly RefundItemRequest[];
  principalAgorot?: number;
  deliveryRefundAgorot?: number;
}

export type ProportionalRefundPlanResult =
  | {
      ok: true;
      allocations: ComputedRefundAllocation[];
      totalPrincipalAgorot: number;
      totalDeliveryRefundAgorot: number;
      totalCommissionReversedAgorot: number;
      totalCashRefundAgorot: number;
      isFullRefundComplete: boolean;
    }
  | {
      ok: false;
      status: 400 | 409;
      error: string;
    };

/**
 * Deterministically plans per-item refund allocations and proportional commission reversals
 * using cumulative rounding so multiple partial refunds always sum to the exact item total
 * and exact item commission with zero 1-agora drift.
 */
export function computeProportionalRefundPlan(
  input: ProportionalRefundPlanInput,
): ProportionalRefundPlanResult {
  if (
    !Number.isFinite(input.orderDeliveryFeeAgorot) ||
    (input.principalAgorot !== undefined && !Number.isFinite(input.principalAgorot)) ||
    (input.deliveryRefundAgorot !== undefined && !Number.isFinite(input.deliveryRefundAgorot)) ||
    (input.itemRequests ?? []).some(
      (r) =>
        (r.refundedQty !== undefined && !Number.isFinite(r.refundedQty)) ||
        (r.principalAgorot !== undefined && !Number.isFinite(r.principalAgorot)),
    )
  ) {
    return { ok: false, status: 400, error: 'قيم الاسترداد الرقمية غير صالحة.' };
  }
  if (input.items.length === 0) {
    return { ok: false, status: 409, error: 'لا توجد بنود قابلة للاسترداد في هذا الطلب.' };
  }

  const priorByItem = new Map<
    string,
    { qty: number; principal: number; commission: number }
  >();
  let priorDeliveryTotal = 0;

  for (const alloc of input.priorAllocations) {
    priorDeliveryTotal += Math.trunc(alloc.deliveryRefundAgorot);
    const cur = priorByItem.get(alloc.orderItemId) ?? { qty: 0, principal: 0, commission: 0 };
    cur.qty += Math.trunc(alloc.refundedQty);
    cur.principal += Math.trunc(alloc.principalAgorot);
    cur.commission += Math.trunc(alloc.commissionReversedAgorot);
    priorByItem.set(alloc.orderItemId, cur);
  }

  const remainingDelivery = Math.max(0, Math.trunc(input.orderDeliveryFeeAgorot) - priorDeliveryTotal);
  const requestedDelivery = Math.trunc(input.deliveryRefundAgorot ?? 0);
  if (requestedDelivery < 0 || requestedDelivery > remainingDelivery) {
    return {
      ok: false,
      status: 409,
      error: `قيمة استرداد التوصيل (\u2066${formatShekels(requestedDelivery)}\u2069) تتجاوز المتبقي القابل للاسترداد (\u2066${formatShekels(remainingDelivery)}\u2069).`,
    };
  }

  const itemState = input.items.map((it) => {
    const prev = priorByItem.get(it.id) ?? { qty: 0, principal: 0, commission: 0 };
    return {
      item: it,
      prevQty: prev.qty,
      prevPrincipal: prev.principal,
      prevCommission: prev.commission,
      remainingQty: Math.max(0, it.quantity - prev.qty),
      remainingPrincipal: Math.max(0, it.lineTotalAgorot - prev.principal),
      remainingCommission: Math.max(0, it.commissionAgorot - prev.commission),
    };
  });
  const stateById = new Map(itemState.map((s) => [s.item.id, s]));

  const computeItemCommissionReversal = (
    st: (typeof itemState)[number],
    principalToRefund: number,
  ): number => {
    if (principalToRefund <= 0 || st.remainingCommission <= 0 || st.item.lineTotalAgorot <= 0) {
      return 0;
    }
    if (principalToRefund >= st.remainingPrincipal) {
      return st.remainingCommission;
    }
    const newCumulativePrincipal = st.prevPrincipal + principalToRefund;
    const targetCumulativeComm = Math.round(
      (st.item.commissionAgorot * newCumulativePrincipal) / st.item.lineTotalAgorot,
    );
    return Math.min(
      st.remainingCommission,
      Math.max(0, targetCumulativeComm - st.prevCommission),
    );
  };

  const allocations: ComputedRefundAllocation[] = [];

  if (input.itemRequests && input.itemRequests.length > 0 && input.principalAgorot !== undefined) {
    return {
      ok: false,
      status: 400,
      error: 'حدد إما بنود الاسترداد التفصيلية أو مبلغ الاسترداد الإجمالي، وليس الاثنين معاً.',
    };
  }

  if (input.itemRequests && input.itemRequests.length > 0) {
    const seen = new Set<string>();
    for (const req of input.itemRequests) {
      if (seen.has(req.orderItemId)) {
        return { ok: false, status: 400, error: 'تكرار نفس البند في طلب الاسترداد الجزئي غير مسموح.' };
      }
      seen.add(req.orderItemId);

      const st = stateById.get(req.orderItemId);
      if (!st) {
        return { ok: false, status: 400, error: 'أحد البنود المطلوبة للاسترداد لا ينتمي إلى هذا الطلب.' };
      }
      if (req.refundedQty === undefined && req.principalAgorot === undefined) {
        return { ok: false, status: 400, error: 'يجب تحديد الكمية أو المبلغ لكل بند في الاسترداد الجزئي.' };
      }

      const qty = req.refundedQty !== undefined ? Math.trunc(req.refundedQty) : 0;
      if (qty < 0 || qty > st.remainingQty) {
        return {
          ok: false,
          status: 409,
          error: `الكمية المطلوب استردادها (\u2066${qty}\u2069) تتجاوز المتبقي (\u2066${st.remainingQty}\u2069).`,
        };
      }

      let principal: number;
      if (req.principalAgorot !== undefined) {
        principal = Math.trunc(req.principalAgorot);
      } else if (qty === st.remainingQty && qty > 0) {
        principal = st.remainingPrincipal;
      } else {
        principal = Math.min(st.remainingPrincipal, qty * st.item.unitPriceAgorot);
      }

      if (principal < 0 || principal > st.remainingPrincipal) {
        return {
          ok: false,
          status: 409,
          error: `مبلغ استرداد البند (\u2066${formatShekels(principal)}\u2069) يتجاوز المتبقي (\u2066${formatShekels(st.remainingPrincipal)}\u2069).`,
        };
      }

      if (principal === 0 && qty === 0) continue;

      allocations.push({
        orderItemId: st.item.id,
        refundedQty: qty,
        principalAgorot: principal,
        deliveryRefundAgorot: 0,
        commissionReversedAgorot: computeItemCommissionReversal(st, principal),
      });
    }
  } else if (input.principalAgorot !== undefined) {
    const requestedPrincipal = Math.trunc(input.principalAgorot);
    const totalRemainingPrincipal = itemState.reduce((s, x) => s + x.remainingPrincipal, 0);
    if (requestedPrincipal < 0 || requestedPrincipal > totalRemainingPrincipal) {
      return {
        ok: false,
        status: 409,
        error: `قيمة الاسترداد (\u2066${formatShekels(requestedPrincipal)}\u2069) تتجاوز المتبقي القابل للاسترداد (\u2066${formatShekels(totalRemainingPrincipal)}\u2069).`,
      };
    }

    if (requestedPrincipal > 0) {
      const eligibleItems = itemState.filter((s) => s.remainingPrincipal > 0);
      let cumulativeRemaining = 0;
      let allocatedSoFar = 0;

      for (let i = 0; i < eligibleItems.length; i += 1) {
        const st = eligibleItems[i]!;
        cumulativeRemaining += st.remainingPrincipal;
        const targetCumulative =
          i === eligibleItems.length - 1
            ? requestedPrincipal
            : Math.round((requestedPrincipal * cumulativeRemaining) / totalRemainingPrincipal);
        const itemPrincipal = Math.min(
          st.remainingPrincipal,
          Math.max(0, targetCumulative - allocatedSoFar),
        );
        allocatedSoFar += itemPrincipal;

        if (itemPrincipal <= 0) continue;

        const qty = itemPrincipal === st.remainingPrincipal ? st.remainingQty : 0;
        allocations.push({
          orderItemId: st.item.id,
          refundedQty: qty,
          principalAgorot: itemPrincipal,
          deliveryRefundAgorot: 0,
          commissionReversedAgorot: computeItemCommissionReversal(st, itemPrincipal),
        });
      }
    }
  } else if (requestedDelivery === 0) {
    return { ok: false, status: 400, error: 'يجب تحديد مبلغ أو بنود للاسترداد.' };
  }

  if (requestedDelivery > 0) {
    if (allocations.length > 0) {
      allocations[0]!.deliveryRefundAgorot = requestedDelivery;
    } else {
      allocations.push({
        orderItemId: input.items[0]!.id,
        refundedQty: 0,
        principalAgorot: 0,
        deliveryRefundAgorot: requestedDelivery,
        commissionReversedAgorot: 0,
      });
    }
  }

  const totalPrincipalAgorot = allocations.reduce((s, a) => s + a.principalAgorot, 0);
  const totalDeliveryRefundAgorot = allocations.reduce((s, a) => s + a.deliveryRefundAgorot, 0);
  const totalCommissionReversedAgorot = allocations.reduce(
    (s, a) => s + a.commissionReversedAgorot,
    0,
  );
  const totalCashRefundAgorot = totalPrincipalAgorot + totalDeliveryRefundAgorot;

  if (totalCashRefundAgorot <= 0) {
    return { ok: false, status: 400, error: 'يجب أن تكون قيمة الاسترداد أكبر من صفر.' };
  }

  const totalRemainingPrincipal = itemState.reduce((s, x) => s + x.remainingPrincipal, 0);
  const isFullRefundComplete =
    totalPrincipalAgorot === totalRemainingPrincipal &&
    totalDeliveryRefundAgorot === remainingDelivery;

  return {
    ok: true,
    allocations,
    totalPrincipalAgorot,
    totalDeliveryRefundAgorot,
    totalCommissionReversedAgorot,
    totalCashRefundAgorot,
    isFullRefundComplete,
  };
}

export function computeReturnWindowHours(sellerChannel: SellerChannel): number {
  return sellerChannel === 'merchant'
    ? DEFAULT_MERCHANT_RETURN_WINDOW_HOURS
    : DEFAULT_PERSONAL_RETURN_WINDOW_HOURS;
}

/**
 * Reconciles an append-only seller ledger as of cutoffIso without a mutable wallet balance.
 * Every entry falls strictly into either pending (eligibleAt > cutoffIso) or cleared (eligibleAt <= cutoffIso).
 */
export function computeSellerStatement(
  entries: readonly LedgerEntryRecord[],
  cutoffIso: string,
): SellerStatementSummary {
  let grossRecordedAgorot = 0;
  let refundedAgorot = 0;
  let pendingEligibilityAgorot = 0;
  let disputedHeldNetAgorot = 0;
  let eligibleSalesGrossAgorot = 0;
  let commissionNetAgorot = 0;
  let inspectionDeductionsAgorot = 0;
  let inboundDeductionsAgorot = 0;
  let alreadyPaidOutAgorot = 0;
  let rawEligibleNetAgorot = 0;
  let allEntriesSumAgorot = 0;

  for (const e of entries) {
    const amt = Math.trunc(e.amountAgorot);
    allEntriesSumAgorot += amt;

    const isPending = e.eligibleAt > cutoffIso;
    if (isPending) {
      pendingEligibilityAgorot += amt;
    } else {
      rawEligibleNetAgorot += amt;
    }

    switch (e.entryType) {
      case 'order_gross_collected':
        grossRecordedAgorot += amt;
        if (!isPending) eligibleSalesGrossAgorot += amt;
        break;
      case 'full_refund_gross_reversal':
      case 'partial_refund_gross_reversal':
        refundedAgorot += amt;
        if (!isPending) eligibleSalesGrossAgorot += amt;
        break;
      case 'platform_commission':
      case 'full_refund_commission_reversal':
      case 'partial_refund_commission_reversal':
        if (!isPending) commissionNetAgorot += amt;
        break;
      case 'inspection_fee_seller':
        if (!isPending) inspectionDeductionsAgorot += amt;
        break;
      case 'inbound_transport_deduction':
        if (!isPending) inboundDeductionsAgorot += amt;
        break;
      case 'dispute_hold':
      case 'dispute_release':
        disputedHeldNetAgorot += amt;
        break;
      case 'payout_disbursed':
        if (!isPending) alreadyPaidOutAgorot += amt;
        break;
    }
  }

  const reconciliationDiffAgorot =
    allEntriesSumAgorot - (pendingEligibilityAgorot + rawEligibleNetAgorot);

  return {
    cutoffIso,
    grossRecordedAgorot,
    refundedAgorot,
    pendingEligibilityAgorot,
    disputedHeldAgorot: disputedHeldNetAgorot === 0 ? 0 : -disputedHeldNetAgorot,
    eligibleSalesGrossAgorot,
    commissionNetAgorot,
    inspectionDeductionsAgorot,
    inboundDeductionsAgorot,
    alreadyPaidOutAgorot,
    rawEligibleNetAgorot,
    eligiblePayableAgorot: Math.max(0, rawEligibleNetAgorot),
    recoverableFromSellerAgorot: Math.max(0, -rawEligibleNetAgorot),
    reconciliationDiffAgorot,
  };
}

/**
 * Independently reconciles completed orders, item snapshots, cash receipts,
 * refund allocations, ledger entries, and weekly payouts so missing or duplicate
 * accounting records are always detected with exact entity IDs.
 */
export function reconcileSellerAccounting(input: ReconciliationInput): ReconciliationResult {
  const issues: ReconciliationIssue[] = [];

  for (const ev of input.cashEvents) {
    if (ev.varianceAgorot !== 0 || ev.actualAgorot - ev.expectedAgorot !== 0) {
      issues.push({
        code: 'UNEXPLAINED_CASH_VARIANCE',
        entityType: 'cash_event',
        entityId: ev.id,
        diffAgorot: Math.abs(ev.actualAgorot - ev.expectedAgorot),
        detail: `Cash event ${ev.id} has variance ${ev.actualAgorot - ev.expectedAgorot}`,
      });
    }
  }

  const itemsByOrder = new Map<string, Array<{ lineTotalAgorot: number; commissionAgorot: number }>>();
  for (const it of input.orderItems) {
    const arr = itemsByOrder.get(it.orderId) ?? [];
    arr.push(it);
    itemsByOrder.set(it.orderId, arr);
  }

  const cashByOrder = new Map<string, typeof input.cashEvents[number][]>();
  const cashBySettlement = new Map<string, typeof input.cashEvents[number][]>();
  for (const ev of input.cashEvents) {
    if (ev.orderId) {
      const arr = cashByOrder.get(ev.orderId) ?? [];
      arr.push(ev);
      cashByOrder.set(ev.orderId, arr);
    }
    if (ev.settlementId) {
      const arr = cashBySettlement.get(ev.settlementId) ?? [];
      arr.push(ev);
      cashBySettlement.set(ev.settlementId, arr);
    }
  }

  const ledgerById = new Map(input.ledgerEntries.map((e) => [e.id, e]));
  const ledgerByOrder = new Map<string, LedgerEntryRecord[]>();
  const ledgerBySettlement = new Map<string, LedgerEntryRecord[]>();
  for (const e of input.ledgerEntries) {
    if (e.orderId) {
      const arr = ledgerByOrder.get(e.orderId) ?? [];
      arr.push(e);
      ledgerByOrder.set(e.orderId, arr);
    }
    if (e.settlementId) {
      const arr = ledgerBySettlement.get(e.settlementId) ?? [];
      arr.push(e);
      ledgerBySettlement.set(e.settlementId, arr);
    }
  }

  const refundsByOrder = new Map<string, typeof input.refundAllocations[number][]>();
  for (const ra of input.refundAllocations) {
    const arr = refundsByOrder.get(ra.orderId) ?? [];
    arr.push(ra);
    refundsByOrder.set(ra.orderId, arr);
  }

  const orderMap = new Map(input.orders.map((o) => [o.id, o]));

  // Check orphan order ledger entries pointing to non-completed/non-collected orders
  for (const e of input.ledgerEntries) {
    if (!e.orderId) continue;
    const ord = orderMap.get(e.orderId);
    if (!ord || ord.status !== 'completed') {
      issues.push({
        code: 'ORPHAN_ORDER_LEDGER_ENTRY',
        entityType: 'ledger',
        entityId: e.orderId,
        diffAgorot: Math.abs(e.amountAgorot),
        detail: `Ledger entry ${e.id} references non-completed order ${e.orderId}`,
      });
    }
  }

  for (const ord of input.orders) {
    const items = itemsByOrder.get(ord.id) ?? [];
    if (items.length > 0) {
      const itemsSubtotal = items.reduce((s, x) => s + x.lineTotalAgorot, 0);
      if (itemsSubtotal !== ord.subtotalAgorot) {
        issues.push({
          code: 'ORDER_ITEM_SUBTOTAL_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.abs(itemsSubtotal - ord.subtotalAgorot),
          detail: `Order ${ord.id} items subtotal ${itemsSubtotal} !== ${ord.subtotalAgorot}`,
        });
      }
      const itemsCommission = items.reduce((s, x) => s + x.commissionAgorot, 0);
      if (itemsCommission !== ord.commissionAgorot) {
        issues.push({
          code: 'ORDER_ITEM_COMMISSION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.abs(itemsCommission - ord.commissionAgorot),
          detail: `Order ${ord.id} items commission ${itemsCommission} !== ${ord.commissionAgorot}`,
        });
      }
    }

    if (ord.status !== 'completed') continue;

    const orderCash = cashByOrder.get(ord.id) ?? [];
    const collectedTotal = orderCash
      .filter((e) => e.eventType === 'shop_receipt' || e.eventType === 'courier_collection')
      .reduce((s, e) => s + e.actualAgorot, 0);
    const expectedCollection = ord.subtotalAgorot + ord.deliveryFeeAgorot;
    if (collectedTotal !== expectedCollection) {
      issues.push({
        code: 'MISSING_OR_MISMATCHED_COLLECTION',
        entityType: 'order',
        entityId: ord.id,
        diffAgorot: Math.abs(collectedTotal - expectedCollection),
        detail: `Order ${ord.id} collected cash ${collectedTotal} !== expected ${expectedCollection}`,
      });
    }

    const orderLedger = ledgerByOrder.get(ord.id) ?? [];
    const grossSum = orderLedger
      .filter((e) => e.entryType === 'order_gross_collected')
      .reduce((s, e) => s + e.amountAgorot, 0);
    if (grossSum !== ord.subtotalAgorot) {
      issues.push({
        code: 'ORDER_GROSS_LEDGER_MISMATCH',
        entityType: 'order',
        entityId: ord.id,
        diffAgorot: Math.abs(grossSum - ord.subtotalAgorot),
        detail: `Order ${ord.id} gross ledger ${grossSum} !== ${ord.subtotalAgorot}`,
      });
    }

    const commSum = orderLedger
      .filter((e) => e.entryType === 'platform_commission')
      .reduce((s, e) => s + e.amountAgorot, 0);
    if (commSum !== -ord.commissionAgorot) {
      issues.push({
        code: 'ORDER_COMMISSION_LEDGER_MISMATCH',
        entityType: 'order',
        entityId: ord.id,
        diffAgorot: Math.abs(commSum + ord.commissionAgorot),
        detail: `Order ${ord.id} commission ledger ${commSum} !== ${-ord.commissionAgorot}`,
      });
    }

    const refundedCash = orderCash
      .filter((e) => e.eventType === 'buyer_refund')
      .reduce((s, e) => s + e.actualAgorot, 0);
    if (refundedCash > collectedTotal) {
      issues.push({
        code: 'REFUND_EXCEEDS_COLLECTED',
        entityType: 'order',
        entityId: ord.id,
        diffAgorot: refundedCash - collectedTotal,
        detail: `Order ${ord.id} refunded ${refundedCash} exceeds collected ${collectedTotal}`,
      });
    }

    const ras = refundsByOrder.get(ord.id) ?? [];
    const principalReversalSum = orderLedger
      .filter(
        (e) =>
          e.entryType === 'full_refund_gross_reversal' ||
          e.entryType === 'partial_refund_gross_reversal',
      )
      .reduce((s, e) => s + e.amountAgorot, 0);
    const commReversalSum = orderLedger
      .filter(
        (e) =>
          e.entryType === 'full_refund_commission_reversal' ||
          e.entryType === 'partial_refund_commission_reversal',
      )
      .reduce((s, e) => s + e.amountAgorot, 0);

    if (
      ord.paymentStatus === 'refunded' ||
      ord.paymentStatus === 'partially_refunded' ||
      ord.custodyStatus === 'refunded' ||
      ras.length > 0 ||
      refundedCash > 0 ||
      principalReversalSum !== 0 ||
      commReversalSum !== 0
    ) {
      if (
        (ras.length > 0 || refundedCash > 0 || principalReversalSum !== 0 || commReversalSum !== 0) &&
        ord.paymentStatus !== 'refunded' &&
        ord.paymentStatus !== 'partially_refunded' &&
        ord.custodyStatus !== 'refunded'
      ) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(1, refundedCash, Math.abs(principalReversalSum), Math.abs(commReversalSum)),
          detail: `Order ${ord.id} has refund records while paymentStatus is ${ord.paymentStatus}`,
        });
      }
      const raPrincipal = ras.reduce((s, r) => s + r.principalAgorot, 0);
      const raDelivery = ras.reduce((s, r) => s + r.deliveryRefundAgorot, 0);
      const raComm = ras.reduce((s, r) => s + r.commissionReversedAgorot, 0);
      if (ras.length === 0 || refundedCash !== raPrincipal + raDelivery) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(1, Math.abs(refundedCash - (raPrincipal + raDelivery))),
          detail: `Order ${ord.id} refund allocations do not match buyer refund cash`,
        });
      }
      if (raDelivery < 0 || raDelivery > ord.deliveryFeeAgorot) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(1, Math.abs(raDelivery - ord.deliveryFeeAgorot)),
          detail: `Order ${ord.id} delivery refund ${raDelivery} exceeds order delivery fee ${ord.deliveryFeeAgorot}`,
        });
      }
      if (principalReversalSum !== -raPrincipal || raPrincipal > ord.subtotalAgorot) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(1, Math.abs(principalReversalSum + raPrincipal)),
          detail: `Order ${ord.id} refund principal ledger mismatch`,
        });
      }
      if (commReversalSum !== raComm || raComm > ord.commissionAgorot) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(1, Math.abs(commReversalSum - raComm)),
          detail: `Order ${ord.id} refund commission reversal mismatch`,
        });
      }
      if (
        (ord.paymentStatus === 'refunded' || ord.custodyStatus === 'refunded') &&
        (raPrincipal !== ord.subtotalAgorot ||
          raDelivery !== ord.deliveryFeeAgorot ||
          raComm !== ord.commissionAgorot)
      ) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: Math.max(
            1,
            Math.abs(ord.subtotalAgorot - raPrincipal) +
              Math.abs(ord.deliveryFeeAgorot - raDelivery) +
              Math.abs(ord.commissionAgorot - raComm),
          ),
          detail: `Order ${ord.id} marked fully refunded but allocations do not cover full order`,
        });
      }
      if (
        ord.paymentStatus === 'partially_refunded' &&
        (raPrincipal + raDelivery <= 0 ||
          raPrincipal + raDelivery >= ord.subtotalAgorot + ord.deliveryFeeAgorot)
      ) {
        issues.push({
          code: 'REFUND_ALLOCATION_MISMATCH',
          entityType: 'order',
          entityId: ord.id,
          diffAgorot: 1,
          detail: `Order ${ord.id} marked partially_refunded with invalid refund total ${raPrincipal + raDelivery}`,
        });
      }

      if (items.length > 0 && ras.some((r) => r.orderItemId)) {
        const itemMap = new Map(
          input.orderItems.filter((i) => i.orderId === ord.id).map((i) => [i.id, i]),
        );
        const byItem = new Map<string, { principal: number; comm: number }>();
        for (const r of ras) {
          if (!r.orderItemId) continue;
          const cur = byItem.get(r.orderItemId) ?? { principal: 0, comm: 0 };
          cur.principal += r.principalAgorot;
          cur.comm += r.commissionReversedAgorot;
          byItem.set(r.orderItemId, cur);
        }
        for (const [itemId, totals] of byItem.entries()) {
          const item = itemMap.get(itemId);
          if (!item || totals.principal > item.lineTotalAgorot || totals.comm > item.commissionAgorot) {
            issues.push({
              code: 'REFUND_ALLOCATION_MISMATCH',
              entityType: 'order',
              entityId: ord.id,
              diffAgorot: Math.max(
                1,
                item
                  ? Math.max(0, totals.principal - item.lineTotalAgorot) +
                      Math.max(0, totals.comm - item.commissionAgorot)
                  : totals.principal,
              ),
              detail: `Order ${ord.id} item ${itemId} refund allocation exceeds item totals`,
            });
          }
        }
      }
    }
  }

  const allActiveAllocatedEntryIds = new Set(
    input.activeSettlementAllocations.map((a) => a.ledgerEntryId),
  );
  const isRefundReversalEntry = (e: LedgerEntryRecord) =>
    e.entryType === 'full_refund_gross_reversal' ||
    e.entryType === 'full_refund_commission_reversal' ||
    e.entryType === 'partial_refund_gross_reversal' ||
    e.entryType === 'partial_refund_commission_reversal';

  for (const st of input.settlements) {
    if (st.status === 'paid') {
      const payoutCash = (cashBySettlement.get(st.id) ?? [])
        .filter((e) => e.eventType === 'seller_payout')
        .reduce((s, e) => s + e.actualAgorot, 0);
      if (
        payoutCash !== st.netDisbursedAgorot ||
        payoutCash + st.transferFeeAgorot !== st.payableAgorot
      ) {
        issues.push({
          code: 'SETTLEMENT_PAYOUT_MISMATCH',
          entityType: 'settlement',
          entityId: st.id,
          diffAgorot: Math.max(
            1,
            Math.abs(payoutCash - st.netDisbursedAgorot) +
              Math.abs(payoutCash + st.transferFeeAgorot - st.payableAgorot),
          ),
          detail: `Settlement ${st.id} cash payout ${payoutCash} mismatches payable ${st.payableAgorot}`,
        });
      }
      const payoutLedger = (ledgerBySettlement.get(st.id) ?? [])
        .filter((e) => e.entryType === 'payout_disbursed')
        .reduce((s, e) => s + e.amountAgorot, 0);
      if (payoutLedger !== -st.payableAgorot) {
        issues.push({
          code: 'SETTLEMENT_LEDGER_MISMATCH',
          entityType: 'settlement',
          entityId: st.id,
          diffAgorot: Math.max(1, Math.abs(payoutLedger + st.payableAgorot)),
          detail: `Settlement ${st.id} payout ledger ${payoutLedger} !== ${-st.payableAgorot}`,
        });
      }
    } else if (st.status === 'ready') {
      const allocs = input.activeSettlementAllocations.filter((a) => a.settlementId === st.id);
      const orderAllocsByOrder = new Map<string, LedgerEntryRecord[]>();
      for (const a of allocs) {
        const entry = ledgerById.get(a.ledgerEntryId);
        if (!entry || !entry.orderId) continue;
        const arr = orderAllocsByOrder.get(entry.orderId) ?? [];
        arr.push(entry);
        orderAllocsByOrder.set(entry.orderId, arr);
      }

      for (const [orderId, orderAllocEntries] of orderAllocsByOrder.entries()) {
        const ord = orderMap.get(orderId);
        if (!ord) continue;

        const batchOrderNet = orderAllocEntries.reduce((s, e) => s + e.amountAgorot, 0);
        const orderEntries = ledgerByOrder.get(ord.id) ?? [];

        if (ord.isDisputed) {
          const unallocatedHoldOrRefundEntries = orderEntries.filter(
            (e) =>
              (e.entryType === 'dispute_hold' || isRefundReversalEntry(e)) &&
              e.eligibleAt <= input.cutoffIso &&
              !allActiveAllocatedEntryIds.has(e.id),
          );
          if (batchOrderNet > 0 || unallocatedHoldOrRefundEntries.length > 0) {
            const unallocatedDiff = unallocatedHoldOrRefundEntries.reduce(
              (s, e) => s + Math.abs(e.amountAgorot),
              0,
            );
            issues.push({
              code: 'DISPUTED_OR_REFUNDED_IN_READY_BATCH',
              entityType: 'settlement',
              entityId: st.id,
              diffAgorot: Math.max(1, batchOrderNet > 0 ? batchOrderNet : unallocatedDiff),
              detail: `Ready settlement ${st.id} still allocates disputed order ${ord.id}`,
            });
          }
        } else if (ord.paymentStatus === 'refunded' || ord.custodyStatus === 'refunded') {
          const unallocatedRefundEntries = orderEntries.filter(
            (e) =>
              isRefundReversalEntry(e) &&
              e.eligibleAt <= input.cutoffIso &&
              !allActiveAllocatedEntryIds.has(e.id),
          );
          if (batchOrderNet > 0 || unallocatedRefundEntries.length > 0) {
            const unallocatedDiff = unallocatedRefundEntries.reduce(
              (s, e) => s + Math.abs(e.amountAgorot),
              0,
            );
            issues.push({
              code: 'DISPUTED_OR_REFUNDED_IN_READY_BATCH',
              entityType: 'settlement',
              entityId: st.id,
              diffAgorot: Math.max(1, batchOrderNet > 0 ? batchOrderNet : unallocatedDiff),
              detail: `Ready settlement ${st.id} still allocates refunded order ${ord.id}`,
            });
          }
        } else if (ord.paymentStatus === 'partially_refunded') {
          const unallocatedRefundEntries = orderEntries.filter(
            (e) =>
              isRefundReversalEntry(e) &&
              e.eligibleAt <= input.cutoffIso &&
              !allActiveAllocatedEntryIds.has(e.id),
          );
          if (unallocatedRefundEntries.length > 0) {
            const unallocatedDiff = unallocatedRefundEntries.reduce(
              (s, e) => s + Math.abs(e.amountAgorot),
              0,
            );
            issues.push({
              code: 'DISPUTED_OR_REFUNDED_IN_READY_BATCH',
              entityType: 'settlement',
              entityId: st.id,
              diffAgorot: Math.max(1, unallocatedDiff),
              detail: `Ready settlement ${st.id} is missing partial refund reversals for order ${ord.id}`,
            });
          }
        }
      }
    }
  }

  const stmt = computeSellerStatement(input.ledgerEntries, input.cutoffIso);
  if (stmt.reconciliationDiffAgorot !== 0) {
    issues.push({
      code: 'STATEMENT_PARTITION_MISMATCH',
      entityType: 'ledger',
      entityId: 'statement',
      diffAgorot: Math.abs(stmt.reconciliationDiffAgorot),
      detail: `Statement cutoff partition mismatch: ${stmt.reconciliationDiffAgorot}`,
    });
  }

  const totalDiff = issues.reduce((s, i) => s + Math.max(1, Math.abs(i.diffAgorot)), 0);
  return {
    ok: issues.length === 0,
    reconciliationDiffAgorot: totalDiff,
    issues,
  };
}
