import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { wholeNumber } from '../../shared/contracts/zod3-behaviour';
import { financialOperations } from '../db/schema';
import type { AppDependencies } from '../http/context';
import { completeOrderHandover } from './fulfillment-service';
import { collectRequesterInspectionFee } from './inspection-service';
import { processPartialOrderRefund, processRemainingFullOrderRefund,
  type PartialOrderRefundParams } from './refund-service';
import { markSettlementPaid } from './settlement-service';
import { VerifiedPayment } from './verified-payment';
import { canonicalJson, canonicalReceiptKey, isValidStaffReceiptRef, normalizeReceiptRef } from './receipt-ref';

const fields = {
  evidence: z.string().trim().min(3).max(160),
  reason: z.string().trim().min(3).max(400),
};
export const paymentReviewSchema = z.discriminatedUnion('outcome', [
  z.object({ ...fields, outcome: z.literal('paid'), receipt: z.string().trim().min(1).max(80),
    amountAgorot: wholeNumber().nonnegative() }).strict(),
  z.object({ ...fields, outcome: z.literal('unpaid') }).strict(),
  z.object({ ...fields, outcome: z.literal('unknown') }).strict(),
]);
type Decision = z.infer<typeof paymentReviewSchema>;
type Attempt = typeof financialOperations.$inferSelect;
const blocked = { ok: false as const, status: 409 as const, error: 'راجع بيانات العملية والإيصال قبل المتابعة.' };

function recordReview(deps: AppDependencies, row: Attempt, actor: string, input: Decision, now: string) {
  deps.sqlite.prepare(`INSERT INTO payment_reviews
    (id,operation_id,actor_id,outcome,evidence,reason,receipt,amount_agorot,original_json,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), row.id, actor, input.outcome, input.evidence,
    input.reason, input.outcome === 'paid' ? input.receipt : row.providerRef, row.amountAgorot,
    JSON.stringify(row), now);
}

// Only batches that claimed one of the original ledger entries conflict.
const conflictingBatches = `
  SELECT DISTINCT replacement.settlement_id
  FROM settlement_allocations original
  JOIN settlement_allocations replacement ON replacement.ledger_entry_id = original.ledger_entry_id
  WHERE original.settlement_id = ? AND original.status = 'voided'
    AND replacement.status = 'active' AND replacement.settlement_id <> original.settlement_id`;

function restorePayout(deps: AppDependencies, id: string, now: string) {
  const conflicts = deps.sqlite.prepare(conflictingBatches).pluck().all(id);
  for (const batch of conflicts) {
    deps.sqlite.prepare(`UPDATE weekly_settlements SET status='invalidated', invalidation_reason=?
      WHERE id=? AND status='ready'`).run('تأكيد صرف تسوية سابقة', batch);
    deps.sqlite.prepare(`UPDATE settlement_allocations SET status='voided', voided_at=?
      WHERE settlement_id=? AND status='active'`).run(now, batch);
  }
  deps.sqlite.prepare(`UPDATE settlement_allocations SET status='active', voided_at=NULL
    WHERE settlement_id=? AND status='voided'`).run(id);
}

function savedRequest(row: Attempt) {
  let raw: unknown;
  try {
    raw = JSON.parse(row.resultJson ?? '{}');
  } catch {
    return null;
  }
  const saved = z.object({
    request: z.record(z.string(), z.unknown()).optional(), requestHash: z.string().optional(),
  }).safeParse(raw);
  if (!saved.success) return null;
  const { request, requestHash } = saved.data;
  if (!request) return row.operationType === 'seller_payout' ? saved.data : null;
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  return sha(canonicalJson(request)) === requestHash || sha(JSON.stringify(request)) === requestHash
    ? saved.data
    : null;
}

function replay(deps: AppDependencies, row: Attempt, actor: string, verified: VerifiedPayment, request: object) {
  const local = { ...deps, cashProvider: verified };
  const id = row.entityId;
  switch (row.operationType) {
    case 'seller_payout':
      return markSettlementPaid(local, actor, id, request);
    case 'order_collection':
      return completeOrderHandover(local, actor, id, request as Parameters<typeof completeOrderHandover>[3]);
    case 'inspection_fee_collection':
      return collectRequesterInspectionFee(local, actor, id, request as Parameters<typeof collectRequesterInspectionFee>[3]);
    case 'buyer_refund': {
      const refund = request as PartialOrderRefundParams & { mode: string };
      return refund.mode === 'partial'
        ? processPartialOrderRefund(local, actor, id, refund)
        : processRemainingFullOrderRefund(local, actor, id, refund);
    }
  }
}

/**
 * Call this once when the server starts. No payment can still be running then, so an open record
 * without an error was left by a crash. The note lets an admin review it like any other unclear payment.
 */
export function markInterruptedPayments(sqlite: Database.Database): number {
  return sqlite.prepare(`UPDATE financial_operations SET error_text = 'server stopped before the result was saved'
    WHERE status = 'pending' AND error_text IS NULL`).run().changes;
}

export async function reviewPayment(deps: AppDependencies, id: string, actor: string, input: Decision) {
  const row = deps.db.select().from(financialOperations).where(eq(financialOperations.id, id)).get();
  if (!row || (row.status !== 'failed' && row.status !== 'pending')) return blocked;
  if (row.status === 'pending' && row.errorText === null) return blocked;
  const now = (deps.now?.() ?? new Date()).toISOString();
  const unchanged = () => Boolean(deps.sqlite.prepare(
    'SELECT 1 FROM financial_operations WHERE id=? AND status=?').get(id, row.status));
  const saved = input.outcome === 'unknown' ? {} : savedRequest(row);
  if (!saved) return blocked;
  if (input.outcome !== 'paid') {
    return deps.sqlite.transaction(() => {
      if (!unchanged()) return blocked;
      if (input.outcome === 'unpaid') {
        deps.db.update(financialOperations).set({ status: 'not_paid', completedAt: now })
          .where(eq(financialOperations.id, id)).run();
      }
      recordReview(deps, row, actor, input, now);
      return { ok: true as const };
    }).immediate();
  }
  const normalizedReceipt = normalizeReceiptRef(input.receipt);
  if (deps.config?.staffReceipts && !isValidStaffReceiptRef(normalizedReceipt)) {
    return { ok: false as const, status: 400 as const, error: 'أدخل رقم الإيصال بصيغة cash: أو bank: بعد التحقق.' };
  }
  if (deps.config?.staffReceipts && deps.config?.pilotPayments === 'cash_only' && normalizedReceipt.startsWith('bank:')) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'الدفع الإلكتروني غير متاح حالياً؛ يُقبل إيصال \u2066cash:\u2069 فقط.',
    };
  }
  const receiptKey = canonicalReceiptKey(normalizedReceipt);
  const storedReceipt = row.providerRef ? normalizeReceiptRef(row.providerRef) : null;
  if (input.amountAgorot !== row.amountAgorot || (storedReceipt && canonicalReceiptKey(storedReceipt) !== receiptKey)) return blocked;
  const safeToRestore = () => row.operationType !== 'seller_payout' || !deps.sqlite.prepare(`
    SELECT 1 FROM weekly_settlements WHERE id IN (${conflictingBatches}) AND status <> 'ready'
  `).get(row.entityId);
  const check = () => unchanged() && safeToRestore() && !deps.sqlite.prepare(`
    SELECT 1 FROM cash_collection_events WHERE receipt_key=? OR receipt_ref=? OR operation_id=?
    UNION ALL SELECT 1 FROM financial_operations WHERE (receipt_key=? OR provider_ref=?) AND id<>?
  `).get(receiptKey, normalizedReceipt, id, receiptKey, normalizedReceipt, id);
  const verified = new VerifiedPayment(id, row.amountAgorot, normalizedReceipt, check, result => {
    if (row.operationType === 'seller_payout') restorePayout(deps, row.entityId, now);
    recordReview(deps, row, actor, { ...input, receipt: normalizedReceipt }, now);
    deps.db.update(financialOperations).set({
      status: 'succeeded', completedAt: now, providerRef: normalizedReceipt, receiptKey,
      resultJson: JSON.stringify({ ...result, requestHash: saved.requestHash }),
    }).where(eq(financialOperations.id, id)).run();
  });
  return replay(deps, row, actor, verified, saved.request ?? {});
}
