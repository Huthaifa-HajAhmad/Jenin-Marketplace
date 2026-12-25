import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AppDb } from '../db/connection';
import { cashCollectionEvents } from '../db/schema';
import { canonicalReceiptKey } from './receipt-ref';

interface CourierCashDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

export interface CourierCashItem {
  orderId: string;
  titleAr: string;
  buyerAlias: string;
  amountAgorot: number;
  collectedAt: string;
}

/** Money that buyers paid to a courier and that has not reached the shop yet, the oldest first. */
export function listCourierCash(sqlite: Database.Database): CourierCashItem[] {
  return sqlite.prepare<[], CourierCashItem>(`
    SELECT c.order_id AS orderId, u.alias_name AS buyerAlias, c.actual_agorot AS amountAgorot, c.created_at AS collectedAt,
      (SELECT group_concat(title_ar_snapshot, '، ') FROM order_items WHERE order_id = c.order_id) AS titleAr
    FROM cash_collection_events c
    JOIN orders o ON o.id = c.order_id
    JOIN users u ON u.id = o.buyer_id
    WHERE c.event_type = 'courier_collection' AND c.payment_channel IS NOT 'bank'
      AND NOT EXISTS (SELECT 1 FROM cash_collection_events r WHERE r.order_id = c.order_id AND r.event_type = 'courier_remittance')
    ORDER BY c.created_at, c.rowid
  `).all();
}

/** Staff counted the courier's money for one order at the shop. The seller's payout never waits for this. */
export function recordCourierRemittance(deps: CourierCashDeps, staffId: string, orderId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  return deps.sqlite.transaction(() => {
    const waiting = listCourierCash(deps.sqlite).find((item) => item.orderId === orderId);
    if (!waiting) return { ok: false as const, status: 409 as const, error: 'لا يوجد مبلغ مع التوصيل لهذا الطلب، أو سُجّل وصوله من قبل.' };
    const receiptRef = `cash:courier-${orderId}`;
    deps.db.insert(cashCollectionEvents).values({
      id: `csh_${crypto.randomUUID()}`,
      orderId,
      eventType: 'courier_remittance',
      custodian: 'shop',
      receiptRef,
      receiptKey: canonicalReceiptKey(receiptRef),
      paymentChannel: 'cash',
      expectedAgorot: waiting.amountAgorot,
      actualAgorot: waiting.amountAgorot,
      recordedById: staffId,
      createdAt: nowIso,
    }).run();
    return { ok: true as const, amountAgorot: waiting.amountAgorot };
  }).immediate();
}
