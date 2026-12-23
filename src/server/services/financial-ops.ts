import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { AppDb } from '../db/connection';
import { cashCollectionEvents, financialOperations } from '../db/schema';
import { canonicalJson, canonicalReceiptKey, normalizeReceiptRef } from './receipt-ref';

export type FinancialOperationType =
  | 'order_collection'
  | 'buyer_refund'
  | 'seller_payout'
  | 'inspection_fee_collection';

export interface FinancialOpError {
  ok: false;
  status: 400 | 403 | 404 | 409 | 410 | 422 | 500;
  error: string;
  issues?: unknown[];
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as Error & { code?: string }).code;
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    err.message.includes('UNIQUE constraint failed')
  );
}

function conflict(error: string) {
  return { kind: 'error' as const, error: { ok: false as const, status: 409 as const, error } };
}

const reconcile = 'تحقق من سجل العملية والإيصال قبل إعادة المحاولة.';

class RecordingRejected extends Error {
  constructor(readonly failure: FinancialOpError) {
    super(failure.error);
  }
}

export async function executeIdempotentFinancialOp<
  TPrepared extends { amountAgorot: number },
  TExternal extends { receiptRef: string },
  TResult extends { ok: true },
>(params: {
  db: AppDb;
  sqlite: Database.Database;
  idempotencyKey?: string;
  request: object;
  manualReceipt?: string;
  operationType: FinancialOperationType;
  entityId: string;
  nowIso: string;
  prepareTx: () => { ok: true; data: TPrepared } | FinancialOpError;
  runExternal: (prepared: TPrepared) => Promise<TExternal>;
  commitTx: (ctx: {
    operationId: string;
    external: TExternal;
    prepared: TPrepared;
  }) => TResult | FinancialOpError;
}): Promise<TResult | FinancialOpError> {
  const effectiveKey = params.idempotencyKey?.trim() || `${params.operationType}:${params.entityId}:${crypto.randomUUID()}`;
  const normalizedManual = params.manualReceipt ? normalizeReceiptRef(params.manualReceipt) : undefined;
  const manualKey = normalizedManual ? canonicalReceiptKey(normalizedManual) : undefined;

  const requestHash = crypto.createHash('sha256').update(canonicalJson(params.request)).digest('hex');

  const phase1 = params.sqlite.transaction(() => {
    const existing = params.db.select().from(financialOperations)
      .where(eq(financialOperations.idempotencyKey, effectiveKey)).get();
    if (existing) {
      if (existing.operationType !== params.operationType || existing.entityId !== params.entityId) {
        return conflict('استُخدم مفتاح الطلب لعملية مالية أخرى.');
      }
      if (!existing.resultJson) return conflict(reconcile);
      const { requestHash: stored, ...result } = JSON.parse(existing.resultJson);
      if (stored !== requestHash) return conflict('تعذّر مطابقة الطلب مع العملية المسجّلة.');
      if (existing.status !== 'succeeded') return conflict(reconcile);
      return { kind: 'cached' as const, result: result as TResult };
    }

    // An older failed attempt may also have reached the provider.
    const unresolved = params.db.select({ id: financialOperations.id }).from(financialOperations)
      .where(and(
        eq(financialOperations.operationType, params.operationType),
        eq(financialOperations.entityId, params.entityId),
        inArray(financialOperations.status, ['pending', 'failed']),
      )).get();
    if (unresolved) return conflict(reconcile);
    if (normalizedManual && manualKey) {
      const reserved = params.db.select({ id: financialOperations.id }).from(financialOperations)
        .where(or(
          eq(financialOperations.receiptKey, manualKey),
          eq(financialOperations.providerRef, normalizedManual),
        )).get();
      const recorded = params.db.select({ id: cashCollectionEvents.id }).from(cashCollectionEvents)
        .where(or(
          eq(cashCollectionEvents.receiptKey, manualKey),
          eq(cashCollectionEvents.receiptRef, normalizedManual),
        )).get();
      if (reserved || recorded) return conflict('رقم الإيصال مستخدم مسبقاً في حركة مالية أخرى.');
    }
    const prep = params.prepareTx();
    if (!prep.ok) return { kind: 'error' as const, error: prep };
    const operationId = 'fop_' + crypto.randomUUID();
    params.db.insert(financialOperations).values({
      id: operationId,
      idempotencyKey: effectiveKey,
      operationType: params.operationType,
      entityId: params.entityId,
      status: 'pending',
      providerRef: normalizedManual || null,
      receiptKey: manualKey || null,
      amountAgorot: prep.data.amountAgorot,
      resultJson: JSON.stringify({ requestHash, request: params.request }),
      createdAt: params.nowIso,
    }).run();
    return { kind: 'proceed' as const, operationId, prepared: prep.data };
  });

  const step = phase1.immediate();
  if (step.kind === 'cached') return step.result;
  if (step.kind === 'error') return step.error;

  const operation = eq(financialOperations.id, step.operationId);
  try {
    const rawExternal = await params.runExternal(step.prepared);
    const normalizedExternal = {
      ...rawExternal,
      receiptRef: normalizeReceiptRef(rawExternal.receiptRef),
    };
    // Save the receipt separately so a local rollback cannot erase it.
    params.db.update(financialOperations).set({
      providerRef: normalizedExternal.receiptRef,
      receiptKey: canonicalReceiptKey(normalizedExternal.receiptRef),
    }).where(operation).run();
    return params.sqlite.transaction(() => {
      const committed = params.commitTx({ operationId: step.operationId, external: normalizedExternal, prepared: step.prepared });
      if (!committed.ok) throw new RecordingRejected(committed);
      params.db.update(financialOperations).set({
        status: 'succeeded',
        resultJson: JSON.stringify({ ...committed, requestHash }),
        completedAt: params.nowIso,
      }).where(operation).run();
      return committed;
    }).immediate();
  } catch (err) {
    // Leave this attempt pending until the provider outcome is reconciled.
    params.db.update(financialOperations).set({
      errorText: err instanceof Error ? err.message : String(err),
    }).where(operation).run();
    if (err instanceof RecordingRejected) {
      return { ...err.failure, error: err.failure.error + ' ' + reconcile };
    }
    if (isUniqueConstraintError(err)) return conflict(reconcile).error;
    throw err;
  }
}
