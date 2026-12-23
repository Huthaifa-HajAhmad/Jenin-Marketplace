import type Database from 'better-sqlite3';
import { desc, eq } from 'drizzle-orm';
import { computeSellerStatement, reconcileSellerAccounting, type LedgerEntryRecord, type ReconciliationIssue } from '../../domain/settlement/ledger';
import { type CashCollectionProvider } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import { cashCollectionEvents, ledgerEntries, orderItems, orders, refundAllocations, settlementAllocations, weeklySettlements } from '../db/schema';
import { invalidateUnpaidSettlementsForSeller } from './refund-service';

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

export function describeReconciliationIssueAr(issue?: ReconciliationIssue): string {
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
