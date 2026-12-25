import crypto from 'node:crypto';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { ACTIVE_DISPUTE_STATUSES, type DisputeStatus } from '../../domain/disputes/rules';
import { computeSellerStatement } from '../../domain/settlement/ledger';
import { StaffReceipts } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import { cashCollectionEvents, disputeCases, financialOperations, ledgerEntries, orders, settlementAllocations, users, weeklySettlements } from '../db/schema';
import { executorFor, VerifiedPayment } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';
import { invalidateUnpaidSettlementsForSeller } from './refund-service';

export { invalidateUnpaidSettlementsForSeller };

import { DEFAULT_BANK_TRANSFER_FEE_AGOROT, describeReconciliationIssueAr, runIndependentSellerReconciliation, type SettlementServiceDeps } from './settlement-reconciliation';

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
    // For example a sale and its full refund. Nobody is paid, but the entries are closed so they do not wait forever.
    const cancelsOut = settleableEntries.length > 0 && settleableEntries.reduce((sum, e) => sum + e.amountAgorot, 0) === 0;
    if (
      (batchSummary.eligiblePayableAgorot <= 0 && !cancelsOut) ||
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
        status: cancelsOut ? 'paid' : 'ready',
        paidAt: cancelsOut ? nowIso : null,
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
      // A seller who still owes the shop has nothing to settle until the next sales cover it.
      `SELECT u.id AS sellerId, u.alias_name AS aliasName
       FROM ledger_entries e
       INNER JOIN users u ON u.id = e.seller_id
       WHERE e.entry_type != 'payout_disbursed'
         AND e.eligible_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM settlement_allocations sa
           WHERE sa.ledger_entry_id = e.id AND sa.status = 'active'
         )
       GROUP BY u.id
       HAVING SUM(e.amount_agorot) >= 0`,
    )
    .all(nowIso) as Array<{ sellerId: string; aliasName: string }>;

  return { settlements, eligibleSellers };
}
