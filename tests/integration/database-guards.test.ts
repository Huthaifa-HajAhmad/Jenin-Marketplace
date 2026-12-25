import { expect, it, onTestFinished } from 'vitest';
import { openDatabase } from '../../src/server/db/connection';
import { markInterruptedPayments } from '../../src/server/services/payment-review';

const AT = '2026-12-10T10:00:00.000Z';

function database() {
  const { sqlite } = openDatabase(':memory:');
  onTestFinished(() => { sqlite.close(); });
  sqlite.pragma('foreign_keys = OFF');
  const insertOrder = (id: string, status: string) => sqlite.prepare(`INSERT INTO orders
    (id, checkout_group_id, checkout_session_id, buyer_id, seller_id, seller_channel, service_mode, fulfillment_method, status,
     subtotal_agorot, commission_rate_bps, commission_agorot, seller_proceeds_agorot, confirm_by_at, ready_by_at, created_at, updated_at)
    VALUES (?, 'g', 'c', 'b', 's', 'personal', 'self', 'shop_pickup', ?, 100, 500, 5, 95, ?, ?, ?, ?)`).run(id, status, AT, AT, AT, AT);
  return { sqlite, insertOrder };
}

it('refuses an order state that the program does not know, and reopening a finished order', () => {
  const { sqlite, insertOrder } = database();
  expect(() => insertOrder('o1', 'finished')).toThrow('unknown order state');
  insertOrder('o2', 'ready_for_handover');
  expect(() => sqlite.exec("UPDATE orders SET custody_status='lost'")).toThrow('unknown order state');
  sqlite.exec("UPDATE orders SET status='cancelled'");
  expect(() => sqlite.exec("UPDATE orders SET status='ready_for_handover'")).toThrow('cannot be reopened');
  // Other facts about a finished order may still change, for example a refund.
  sqlite.exec("UPDATE orders SET is_disputed=1, payment_status='refunded', status='cancelled'");
});

it('never changes or removes a money record', () => {
  const { sqlite } = database();
  sqlite.exec(`
    INSERT INTO ledger_entries (id, seller_id, entry_type, amount_agorot, eligible_at, policy_snapshot_json, description_ar, created_at)
      VALUES ('l', 's', 'order_gross_collected', 100, '${AT}', '{}', 'قيد', '${AT}');
    INSERT INTO cash_collection_events (id, event_type, custodian, receipt_ref, expected_agorot, actual_agorot, recorded_by_id, created_at)
      VALUES ('c', 'shop_receipt', 'shop', 'r', 100, 100, 'u', '${AT}');`);
  for (const change of [
    'UPDATE ledger_entries SET amount_agorot=1', 'DELETE FROM ledger_entries',
    'UPDATE cash_collection_events SET actual_agorot=1', 'DELETE FROM cash_collection_events',
  ]) expect(() => sqlite.exec(change)).toThrow('append-only');
});

it('finds the messages of a chat and the items of an order without reading the whole table', () => {
  const { sqlite } = database();
  const plan = (query: string) => (sqlite.prepare(`EXPLAIN QUERY PLAN ${query}`).all() as Array<{ detail: string }>).map((row) => row.detail).join();
  for (const query of [
    "SELECT * FROM messages WHERE thread_id='t'", "SELECT * FROM threads WHERE buyer_id='u' OR seller_id='u'",
    "SELECT * FROM order_items WHERE order_id='o'", "SELECT * FROM orders WHERE buyer_id='u'",
    "SELECT * FROM cash_collection_events WHERE order_id='o'", "SELECT * FROM ledger_entries WHERE order_id='o'",
  ]) expect(plan(query)).not.toContain('SCAN');
});

it('lets an admin review a payment that a crash left open', () => {
  const { sqlite } = database();
  sqlite.exec(`INSERT INTO financial_operations (id, idempotency_key, operation_type, entity_id, status, amount_agorot, created_at)
    VALUES ('open', 'k1', 'order_collection', 'o', 'pending', 100, '${AT}'), ('done', 'k2', 'order_collection', 'o', 'succeeded', 100, '${AT}')`);
  expect(markInterruptedPayments(sqlite)).toBe(1);
  expect(sqlite.prepare('SELECT id FROM financial_operations WHERE error_text IS NOT NULL').pluck().all()).toEqual(['open']);
});
