import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { ACTIVE_DISPUTE_STATUSES, type DisputeStatus } from '../../domain/disputes/rules';
import {
  computeSellerStatement,
  reconcileSellerAccounting,
  type LedgerEntryRecord,
  type PayoutMethod,
  type ReconciliationIssue,
} from '../../domain/settlement/ledger';
import { StaffReceipts, type CashCollectionProvider } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import {
  cashCollectionEvents,
  disputeCases,
  disputeHolds,
  financialOperations,
  ledgerEntries,
  orderItems,
  orders,
  refundAllocations,
  settlementAllocations,
  users,
  weeklySettlements,
} from '../db/schema';
import { executorFor, VerifiedPayment } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';
import {
  invalidateUnpaidSettlementsForSeller,
  processRemainingFullOrderRefund,
} from './refund-service';

export { invalidateUnpaidSettlementsForSeller };

export interface SettlementServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  cashProvider: CashCollectionProvider;
  now?: () => Date;
  defaultBankTransferFeeAgorot?: number;
}

export const DEFAULT_BANK_TRANSFER_FEE_AGOROT = 500;

const RECONCILIATION_ISSUE_LABELS_AR: Record<ReconciliationIssue['code'], string> = {
  UNEXPLAINED_CASH_VARIANCE: 'فرق غير مفسّر في سجل التحصيل النقدي',
  ORDER_ITEM_SUBTOTAL_MISMATCH: 'عدم تطابق مجموع بنود الطلب مع قيمته الإجمالية',
  ORDER_ITEM_COMMISSION_MISMATCH: 'عدم تطابق عمولة البنود مع عمولة الطلب',
  MISSING_OR_MISMATCHED_COLLECTION: 'تحصيل نقدي ناقص أو غير مطابق للطلب',
  ORDER_GROSS_LEDGER_MISMATCH: 'عدم تطابق قيد إجمالي الطلب في كشف الحساب',
  ORDER_COMMISSION_LEDGER_MISMATCH: 'عدم تطابق قيد العمولة في كشف الحساب',
  ORPHAN_ORDER_LEDGER_ENTRY: 'قيد مالي مرتبط بطلب غير مكتمل',
  REFUND_EXCEEDS_COLLECTED: 'قيمة الاسترداد تتجاوز المبلغ المحصّل',
  REFUND_ALLOCATION_MISMATCH: 'عدم تطابق توزيعات الاسترداد مع القيود المالية',
  SETTLEMENT_PAYOUT_MISMATCH: 'عدم تطابق مبلغ الصرف مع قيمة التسوية',
  SETTLEMENT_LEDGER_MISMATCH: 'عدم تطابق قيد صرف التسوية في كشف الحساب',
  DISPUTED_OR_REFUNDED_IN_READY_BATCH: 'وجود طلب متنازع عليه أو مُسترد ضمن دفعة جاهزة للصرف',
  STATEMENT_PARTITION_MISMATCH: 'تباين في تقسيم الرصيد المعلّق والمستحق',
};

function describeReconciliationIssueAr(issue?: ReconciliationIssue): string {
  if (!issue) return 'تباين محاسبي';
  return RECONCILIATION_ISSUE_LABELS_AR[issue.code] ?? 'تباين محاسبي';
}

export function runIndependentSellerReconciliation(
  db: AppDb,
  sellerId: string,
  cutoffIso: string,
) {
  const sellerOrders = db.select().from(orders).where(eq(orders.sellerId, sellerId)).all();
  const sellerOrderIds = new Set(sellerOrders.map((o) => o.id));
  const sellerSettlements = db
    .select()
    .from(weeklySettlements)
    .where(eq(weeklySettlements.sellerId, sellerId))
    .all();
  const sellerSettlementIds = new Set(sellerSettlements.map((s) => s.id));

  const sellerEntries = db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.sellerId, sellerId))
    .orderBy(desc(ledgerEntries.createdAt))
    .all() as LedgerEntryRecord[];

  const allOrderItems =
    sellerOrderIds.size > 0
      ? db
          .select({
            id: orderItems.id,
            orderId: orderItems.orderId,
            lineTotalAgorot: orderItems.lineTotalAgorot,
            commissionAgorot: orderItems.commissionAgorot,
          })
          .from(orderItems)
          .all()
          .filter((i) => sellerOrderIds.has(i.orderId))
      : [];

  const relevantCash = db
    .select()
    .from(cashCollectionEvents)
    .all()
    .filter(
      (c) =>
        (c.orderId && sellerOrderIds.has(c.orderId)) ||
        (c.settlementId && sellerSettlementIds.has(c.settlementId)),
    );

  const relevantRefundAllocs =
    sellerOrderIds.size > 0
      ? db
          .select()
          .from(refundAllocations)
          .all()
          .filter((r) => sellerOrderIds.has(r.orderId))
      : [];

  const activeAllocs =
    sellerSettlementIds.size > 0
      ? db
          .select({
            settlementId: settlementAllocations.settlementId,
            ledgerEntryId: settlementAllocations.ledgerEntryId,
          })
          .from(settlementAllocations)
          .where(eq(settlementAllocations.status, 'active'))
          .all()
          .filter((a) => sellerSettlementIds.has(a.settlementId))
      : [];

  const reconciliation = reconcileSellerAccounting({
    cutoffIso,
    orders: sellerOrders.map((o) => ({
      id: o.id,
      status: o.status,
      paymentStatus: o.paymentStatus,
      custodyStatus: o.custodyStatus,
      subtotalAgorot: o.subtotalAgorot,
      deliveryFeeAgorot: o.deliveryFeeAgorot,
      commissionAgorot: o.commissionAgorot,
      isDisputed: o.isDisputed,
    })),
    orderItems: allOrderItems,
    cashEvents: relevantCash.map((c) => ({
      id: c.id,
      orderId: c.orderId,
      settlementId: c.settlementId,
      eventType: c.eventType,
      expectedAgorot: c.expectedAgorot,
      actualAgorot: c.actualAgorot,
      varianceAgorot: c.varianceAgorot,
    })),
    ledgerEntries: sellerEntries,
    refundAllocations: relevantRefundAllocs.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      orderItemId: r.orderItemId,
      principalAgorot: r.principalAgorot,
      deliveryRefundAgorot: r.deliveryRefundAgorot,
      commissionReversedAgorot: r.commissionReversedAgorot,
    })),
    settlements: sellerSettlements.map((s) => ({
      id: s.id,
      status: s.status,
      payableAgorot: s.payableAgorot,
      transferFeeAgorot: s.transferFeeAgorot,
      netDisbursedAgorot: s.netDisbursedAgorot,
    })),
    activeSettlementAllocations: activeAllocs,
  });

  const baseSummary = computeSellerStatement(sellerEntries, cutoffIso);
  const summary = {
    ...baseSummary,
    reconciliationDiffAgorot: reconciliation.reconciliationDiffAgorot,
  };

  return {
    summary,
    reconciliation,
    entries: sellerEntries,
    settlements: sellerSettlements,
    activeAllocs,
  };
}

/**
 * Holds disputed order proceeds out of weekly settlement without mutating past ledger entries,
 * and invalidates any unpaid prepared settlement batches for this seller.
 */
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

    const invalidatedBatches = invalidateUnpaidSettlementsForSeller(
      deps.db,
      order.sellerId,
      nowIso,
      `إلغاء تسوية غير مدفوعة لفتح نزاع على الطلب #${order.id.slice(0, 8)}`,
    );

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

export function getSellerStatementView(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  sellerId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const seller = deps.db.select().from(users).where(eq(users.id, sellerId)).get();
  if (!seller) {
    return { ok: false as const, status: 404 as const, error: 'البائع غير موجود.' };
  }

  const disclosedBankTransferFeeAgorot =
    deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;

  const { summary, reconciliation, entries, settlements } = runIndependentSellerReconciliation(
    deps.db,
    sellerId,
    nowIso,
  );

  const sortedPayouts = [...settlements].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const nextPayout = sortedPayouts.find((p) => p.status === 'ready') ?? null;

  const publicEntries = entries.map((e) => ({
    id: e.id,
    orderId: e.orderId,
    inspectionId: e.inspectionId,
    entryType: e.entryType,
    amountAgorot: e.amountAgorot,
    eligibleAt: e.eligibleAt,
    descriptionAr: e.descriptionAr,
    createdAt: e.createdAt,
  }));

  return {
    ok: true as const,
    payoutMethod: seller.payoutMethod,
    bankTransferFeeAgorot:
      seller.payoutMethod === 'bank_transfer' ? disclosedBankTransferFeeAgorot : 0,
    disclosedBankTransferFeeAgorot,
    summary,
    reconciliationIssues: reconciliation.issues,
    nextPayout,
    payouts: sortedPayouts,
    entries: publicEntries,
  };
}

export function updateSellerPayoutMethod(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  sellerId: string,
  params: { payoutMethod: PayoutMethod },
) {
  const disclosedBankFee = deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;
  const fee = params.payoutMethod === 'cash_shop' ? 0 : disclosedBankFee;
  deps.db
    .update(users)
    .set({ payoutMethod: params.payoutMethod, bankTransferFeeAgorot: fee })
    .where(eq(users.id, sellerId))
    .run();
  return {
    ok: true as const,
    payoutMethod: params.payoutMethod,
    bankTransferFeeAgorot: fee,
    disclosedBankTransferFeeAgorot: disclosedBankFee,
  };
}

/**
 * Generates an auditable weekly settlement run for cleared, undisputed seller entries
 * using settlement_allocations so historical ledger entries remain strictly immutable.
 */
export function runWeeklySettlement(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  sellerId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const disclosedBankFee = deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;

  const tx = deps.sqlite.transaction(() => {
    const seller = deps.db.select().from(users).where(eq(users.id, sellerId)).get();
    if (!seller) {
      return { ok: false as const, status: 404 as const, error: 'البائع غير موجود.' };
    }

    const { summary: fullSummary, reconciliation, entries: allEntries, activeAllocs } =
      runIndependentSellerReconciliation(deps.db, sellerId, nowIso);

    if (!reconciliation.ok) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `فشل التحقق المحاسبي لكشف البائع قبل التسوية (${describeReconciliationIssueAr(reconciliation.issues[0])}).`,
        issues: reconciliation.issues,
      };
    }

    const allocatedEntryIds = new Set(activeAllocs.map((a) => a.ledgerEntryId));
    const disputedOrderIds = new Set(
      deps.db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.sellerId, sellerId), eq(orders.isDisputed, true)))
        .all()
        .map((o) => o.id),
    );
    const activeCaseRows = deps.db
      .select({
        orderId: disputeCases.orderId,
        status: disputeCases.status,
        refundProcessingStatus: disputeCases.refundProcessingStatus,
      })
      .from(disputeCases)
      .innerJoin(orders, eq(disputeCases.orderId, orders.id))
      .where(eq(orders.sellerId, sellerId))
      .all();
    for (const row of activeCaseRows) {
      if (
        ACTIVE_DISPUTE_STATUSES.includes(row.status as DisputeStatus) ||
        row.refundProcessingStatus === 'pending_cash_refund'
      ) {
        disputedOrderIds.add(row.orderId);
      }
    }

    const candidateEntries = allEntries.filter(
      (e) =>
        e.entryType !== 'payout_disbursed' &&
        !allocatedEntryIds.has(e.id) &&
        e.eligibleAt <= nowIso,
    );

    const disputedCandidateNetByOrder = new Map<string, number>();
    for (const e of candidateEntries) {
      if (e.orderId && disputedOrderIds.has(e.orderId)) {
        disputedCandidateNetByOrder.set(
          e.orderId,
          (disputedCandidateNetByOrder.get(e.orderId) ?? 0) + e.amountAgorot,
        );
      }
    }

    const settleableEntries = candidateEntries.filter((e) => {
      if (!e.orderId || !disputedOrderIds.has(e.orderId)) {
        return true;
      }
      return (disputedCandidateNetByOrder.get(e.orderId) ?? 0) < 0;
    });

    const batchSummary = computeSellerStatement(settleableEntries, nowIso);
    if (
      batchSummary.eligiblePayableAgorot <= 0 ||
      fullSummary.eligiblePayableAgorot < batchSummary.eligiblePayableAgorot
    ) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا توجد أرباح مستحقة وغير متنازع عليها جاهزة للتسوية الآن.',
      };
    }

    const transferFeeAgorot =
      seller.payoutMethod === 'bank_transfer'
        ? Math.min(disclosedBankFee, batchSummary.eligiblePayableAgorot)
        : 0;
    const netDisbursedAgorot = batchSummary.eligiblePayableAgorot - transferFeeAgorot;
    const settlementId = `stl_${crypto.randomUUID()}`;

    deps.db
      .insert(weeklySettlements)
      .values({
        id: settlementId,
        sellerId,
        cutoffAt: nowIso,
        payoutMethod: seller.payoutMethod,
        grossAgorot: batchSummary.grossRecordedAgorot,
        refundsAgorot: batchSummary.refundedAgorot,
        commissionNetAgorot: batchSummary.commissionNetAgorot,
        inspectionDeductionsAgorot: batchSummary.inspectionDeductionsAgorot,
        inboundDeductionsAgorot: batchSummary.inboundDeductionsAgorot,
        pendingEligibilityAgorot: fullSummary.pendingEligibilityAgorot,
        disputedHeldAgorot: fullSummary.disputedHeldAgorot,
        payableAgorot: batchSummary.eligiblePayableAgorot,
        transferFeeAgorot,
        netDisbursedAgorot,
        reconciliationDiffAgorot: fullSummary.reconciliationDiffAgorot,
        status: 'ready',
        createdAt: nowIso,
      })
      .run();

    for (const e of settleableEntries) {
      deps.db
        .insert(settlementAllocations)
        .values({
          id: `sta_${crypto.randomUUID()}`,
          settlementId,
          ledgerEntryId: e.id,
          status: 'active',
          createdAt: nowIso,
        })
        .run();
    }

    const created = deps.db
      .select()
      .from(weeklySettlements)
      .where(eq(weeklySettlements.id, settlementId))
      .get()!;
    return { ok: true as const, settlement: created };
  });

  return tx.immediate();
}

function hasOtherUnresolvedPayout(db: AppDb, sellerId: string, settlementId: string) {
  // A refund can invalidate a batch after the provider has already paid it.
  return db.select({ id: financialOperations.id })
    .from(financialOperations)
    .innerJoin(weeklySettlements, eq(weeklySettlements.id, financialOperations.entityId))
    .where(and(
      eq(weeklySettlements.sellerId, sellerId),
      ne(weeklySettlements.id, settlementId),
      eq(financialOperations.operationType, 'seller_payout'),
      inArray(financialOperations.status, ['pending', 'failed']),
    )).get();
}

export async function markSettlementPaid(
  deps: SettlementServiceDeps,
  staffId: string,
  settlementId: string,
  params?: { receiptRef?: string; notes?: string; idempotencyKey?: string },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const validateReadyBatch = () => {
    const settlement = deps.db
      .select()
      .from(weeklySettlements)
      .where(eq(weeklySettlements.id, settlementId))
      .get();
    if (!settlement) {
      return { ok: false as const, status: 404 as const, error: 'التسوية غير موجودة.' };
    }
    if (settlement.status === 'paid') {
      return { ok: false as const, status: 409 as const, error: 'تم صرف هذه التسوية مسبقاً.' };
    }
    const channel = settlement.payoutMethod === 'cash_shop' ? 'cash:' : 'bank:';
    const normalizedRef = params?.receiptRef ? normalizeReceiptRef(params.receiptRef) : '';
    if (deps.cashProvider instanceof StaffReceipts && !normalizedRef.startsWith(channel)) {
      return { ok: false as const, status: 409 as const, error: 'طريقة الإيصال لا تطابق طريقة صرف التسوية.' };
    }
    // A verified payout happened before the later refund changed this balance.
    if (deps.cashProvider instanceof VerifiedPayment) {
      return { ok: true as const, data: { settlement, amountAgorot: settlement.netDisbursedAgorot } };
    }
    if (settlement.status === 'invalidated') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'تم إلغاء هذه التسوية لتغيّر رصيد البائع بنزاع أو استرداد. أنشئ تسوية جديدة.',
      };
    }

    if (hasOtherUnresolvedPayout(deps.db, settlement.sellerId, settlementId)) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'توقف الصرف لوجود دفعة غير محسومة من تسوية سابقة لهذا البائع. راجع سجل الدفع والإيصال أولاً.',
      };
    }

    const { summary, reconciliation } = runIndependentSellerReconciliation(
      deps.db,
      settlement.sellerId,
      nowIso,
    );
    if (!reconciliation.ok) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `توقف الصرف لوجود خلل في المطابقة المحاسبية (${describeReconciliationIssueAr(reconciliation.issues[0])}).`,
        issues: reconciliation.issues,
      };
    }

    if (summary.eligiblePayableAgorot < settlement.payableAgorot) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'تراجع الرصيد المستحق للبائع بعد تجهيز هذه التسوية. يجب إعادة احتساب تسوية جديدة.',
      };
    }

    return {
      ok: true as const,
      data: {
        settlement,
        amountAgorot: settlement.netDisbursedAgorot,
      },
    };
  };

  return executorFor(deps.cashProvider)({
    request: params ?? {},
    manualReceipt: params?.receiptRef ? normalizeReceiptRef(params.receiptRef) : undefined,
    db: deps.db,
    sqlite: deps.sqlite,
    idempotencyKey: params?.idempotencyKey,
    operationType: 'seller_payout',
    entityId: settlementId,
    nowIso,
    prepareTx: validateReadyBatch,
    runExternal: async (prep) =>
      params?.receiptRef?.trim()
        ? { receiptRef: normalizeReceiptRef(params.receiptRef) }
        : deps.cashProvider.recordSellerPayout({
            settlementId: prep.settlement.id,
            method: prep.settlement.payoutMethod,
            netDisbursedAgorot: prep.settlement.netDisbursedAgorot,
          }),
    commitTx: ({ operationId, external }) => {
      const check = validateReadyBatch();
      if (!check.ok) {
        return check;
      }
      const { settlement } = check.data;

      deps.db
        .insert(ledgerEntries)
        .values({
          id: `ldg_${crypto.randomUUID()}`,
          sellerId: settlement.sellerId,
          settlementId: settlement.id,
          entryType: 'payout_disbursed',
          amountAgorot: -settlement.payableAgorot,
          eligibleAt: nowIso,
          policySnapshotJson: JSON.stringify({
            payoutMethod: settlement.payoutMethod,
            transferFeeAgorot: settlement.transferFeeAgorot,
            netDisbursedAgorot: settlement.netDisbursedAgorot,
          }),
          descriptionAr: `صرف مستحقات أسبوعية (${settlement.payoutMethod === 'cash_shop' ? 'نقداً بالمحل' : 'تحويل بنكي'})`,
          createdAt: nowIso,
        })
        .run();

      deps.db
        .insert(cashCollectionEvents)
        .values({
          id: `csh_${crypto.randomUUID()}`,
          settlementId: settlement.id,
          operationId,
          eventType: 'seller_payout',
          custodian: settlement.payoutMethod === 'cash_shop' ? 'shop' : 'bank',
          receiptRef: external.receiptRef,
          receiptKey: canonicalReceiptKey(external.receiptRef),
          paymentChannel: detectPaymentChannel(external.receiptRef),
          expectedAgorot: settlement.netDisbursedAgorot,
          actualAgorot: settlement.netDisbursedAgorot,
          deliveryFeeAgorot: 0,
          varianceAgorot: 0,
          recordedById: staffId,
          notes: params?.notes ?? null,
          createdAt: nowIso,
        })
        .run();

      deps.db
        .update(weeklySettlements)
        .set({
          status: 'paid',
          payoutReceiptRef: external.receiptRef,
          paidAt: nowIso,
        })
        .where(eq(weeklySettlements.id, settlement.id))
        .run();

      return {
        ok: true as const,
        settlementId: settlement.id,
        payoutReceiptRef: external.receiptRef,
        netDisbursedAgorot: settlement.netDisbursedAgorot,
      };
    },
  });
}

export function listAdminSettlements(deps: Omit<SettlementServiceDeps, 'cashProvider'>) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const settlements = deps.db
    .select({
      id: weeklySettlements.id,
      sellerId: weeklySettlements.sellerId,
      sellerAlias: users.aliasName,
      shopName: users.shopName,
      payoutMethod: weeklySettlements.payoutMethod,
      payableAgorot: weeklySettlements.payableAgorot,
      transferFeeAgorot: weeklySettlements.transferFeeAgorot,
      netDisbursedAgorot: weeklySettlements.netDisbursedAgorot,
      disputedHeldAgorot: weeklySettlements.disputedHeldAgorot,
      status: weeklySettlements.status,
      invalidationReason: weeklySettlements.invalidationReason,
      payoutReceiptRef: weeklySettlements.payoutReceiptRef,
      createdAt: weeklySettlements.createdAt,
      paidAt: weeklySettlements.paidAt,
    })
    .from(weeklySettlements)
    .innerJoin(users, eq(weeklySettlements.sellerId, users.id))
    .orderBy(desc(weeklySettlements.createdAt))
    .all();

  const eligibleSellers = deps.sqlite
    .prepare(
      `SELECT DISTINCT u.id AS sellerId, u.alias_name AS aliasName
       FROM ledger_entries e
       INNER JOIN users u ON u.id = e.seller_id
       WHERE e.entry_type != 'payout_disbursed'
         AND e.eligible_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM settlement_allocations sa
           WHERE sa.ledger_entry_id = e.id AND sa.status = 'active'
         )`,
    )
    .all(nowIso) as Array<{ sellerId: string; aliasName: string }>;

  return { settlements, eligibleSellers };
}
