import { executeIdempotentFinancialOp } from '../../src/server/services/financial-ops';
import fs from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { SimulatedCashCollectionAdapter } from '../../src/server/adapters/cash-collection';
import {
  createApprovedTestListing, createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function setup(staffReceipts = false) {
  const { app, bundle, advanceHours } = createIsolatedNotificationApp(handles, undefined, staffReceipts);
  const { sqlite } = bundle;
  const admin = await verifyTestUser(app, '+970599111001', 'مشرف');
  const seller = await verifyTestUser(app, '+970599111002', 'بائع');
  const other = await verifyTestUser(app, '+970599111003', 'تاجر');
  const buyer = await verifyTestUser(app, '+970599111004', 'مشتري');
  sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
  const payout = vi.spyOn(SimulatedCashCollectionAdapter.prototype, 'recordSellerPayout');
  const post = (route: string, body = {}, Cookie = admin.cookie) => app.request('/api/' + route, {
    method: 'POST', headers: { Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  async function sale(owner: typeof seller, stopAtHub = false, direct = false) {
    const item = await createApprovedTestListing(app, admin.cookie, owner.cookie, {
      titleAr: 'بنطال للبيع',
      ...(direct ? { fulfillmentOptions: ['shop_pickup', 'courier_delivery'] } : {}),
    });
    const checkout = await post('checkout/start', {
      fulfillmentMethod: direct ? 'direct_courier' : 'shop_pickup', items: [{ ...item, quantity: 1 }],
    }, buyer.cookie);
    const { checkoutSessionId } = await checkout.json() as { checkoutSessionId: string };
    const placed = await post('checkout/' + checkoutSessionId + '/submit', direct ? { delivery: { town: 'جنين', landmark: 'شارع المدرسة، بجانب المسجد' } } : {}, buyer.cookie);
    const id = (await placed.json() as { orders: { id: string }[] }).orders[0]!.id;
    expect((await post('seller/orders/' + id + '/confirm', {}, owner.cookie)).status).toBe(200);
    if (direct) return id;
    expect((await post('admin/orders/' + id + '/arrive-hub')).status).toBe(200);
    if (stopAtHub) return id;
    expect((await post('admin/orders/' + id + '/handover', {
      custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 0,
    })).status).toBe(200);
    advanceHours(25);
    return id;
  }
  async function batch(owner: typeof seller) {
    const response = await post('admin/settlements/run-weekly', { sellerId: owner.userId });
    expect(response.status).toBe(201);
    return (await response.json() as { settlement: { id: string } }).settlement.id;
  }
  const pay = (id: string, body: object) => post('admin/settlements/' + id + '/mark-paid', body);
  return { app, bundle, admin, buyer, seller, other, sqlite, payout, post, sale, batch, pay, advanceHours };
}

it.each(['pending', 'failed'])('blocks replacement payments for a seller with a %s payout', async status => {
  const { app, admin, buyer, seller, other, sqlite, payout, post, sale, batch, pay } = await setup();
  const order = await sale(seller);
  const original = await batch(seller);
  app.onError((err, c) => {
    if (!err.message.includes('payout write failed')) throw err;
    return c.json({ error: err.message }, 500);
  });
  sqlite.exec(`CREATE TRIGGER fail_payment BEFORE INSERT ON cash_collection_events
    WHEN NEW.event_type='seller_payout' BEGIN SELECT RAISE(ABORT, 'payout write failed'); END;`);
  expect((await pay(original, { idempotencyKey: 'original-key' })).status).toBe(500);
  sqlite.exec('DROP TRIGGER fail_payment');
  expect(payout).toHaveBeenCalledTimes(1);
  if (status === 'failed') {
    sqlite.prepare("UPDATE financial_operations SET status='failed' WHERE entity_id=?").run(original);
  }
  expect((await post('admin/orders/' + order + '/partial-refund', {
    reason: 'تعويض جزئي عن عيب', principalAgorot: 3000,
  })).status).toBe(200);
  expect(sqlite.prepare('SELECT status FROM weekly_settlements WHERE id=?').pluck().get(original)).toBe('invalidated');
  const replacement = await batch(seller);
  expect(replacement).not.toBe(original);
  const url = '/api/admin/payment-review';
  expect((await app.request(url)).status).toBe(401);
  expect((await app.request(url, { headers: { Cookie: buyer.cookie } })).status).toBe(403);
  const response = await app.request(url, { headers: { Cookie: admin.cookie } });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const queue = await response.json();
  expect(queue).toMatchObject({ items: [{ entityId: original, status, amountAgorot: 11400,
    operationType: 'seller_payout', receipt: expect.any(String), replacements: [replacement] }] });
  expect(JSON.stringify(queue)).not.toContain('original-key');
  expect(JSON.stringify(queue)).not.toContain('payout write failed');
  for (const body of [{ idempotencyKey: 'fresh-key' }, { receiptRef: 'MANUAL-123' }, {}]) {
    const response = await pay(replacement, body);
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('تسوية سابقة');
  }
  expect(payout).toHaveBeenCalledTimes(1);
  expect(sqlite.prepare('SELECT id FROM financial_operations WHERE entity_id=?').get(replacement)).toBeUndefined();
  expect(sqlite.prepare("SELECT id FROM ledger_entries WHERE entry_type='payout_disbursed'").all()).toEqual([]);
  const attempt = (queue as { items: { id: string; receipt: string }[] }).items[0]!;
  const resolve = 'admin/payment-review/' + attempt.id;
  const evidence = { evidence: 'statement-123', reason: 'تمت مراجعة كشف الدفع' };
  const paid = { ...evidence, outcome: 'paid', receipt: attempt.receipt, amountAgorot: 11400 };
  sqlite.prepare("UPDATE users SET role='staff' WHERE id=?").run(other.userId);
  expect((await post(resolve, paid, other.cookie)).status).toBe(403);
  expect((await post(resolve, { ...evidence, outcome: 'unknown' })).status).toBe(200);
  expect((await pay(replacement, {})).status).toBe(409);
  expect((await post(resolve, { ...paid, amountAgorot: 100 })).status).toBe(409);
  expect((await post(resolve, { ...paid, receipt: 'different' })).status).toBe(409);
  const final = status === 'pending' ? paid : { ...evidence, outcome: 'unpaid' };
  const result = await post(resolve, final);
  expect(result.status, await result.clone().text()).toBe(200);
  expect((await post(resolve, final)).status).toBe(409);
  expect(payout).toHaveBeenCalledTimes(1);
  const audit = await app.request(url + '/history', { headers: { Cookie: admin.cookie } });
  expect(audit.status).toBe(200);
  expect(await audit.json()).toMatchObject({ items: [{ outcome: final.outcome }, { outcome: 'unknown' }] });
  expect((await app.request(url + '/history', { headers: { Cookie: other.cookie } })).status).toBe(403);
  const history = sqlite.prepare('SELECT actor_id, outcome, evidence, reason FROM payment_reviews ORDER BY rowid').all();
  expect(history).toEqual(['unknown', final.outcome].map(outcome => ({ actor_id: admin.userId, outcome, ...evidence })));
  const cash = sqlite.prepare("SELECT actual_agorot FROM cash_collection_events WHERE event_type='seller_payout'").pluck();
  const ledger = sqlite.prepare("SELECT amount_agorot FROM ledger_entries WHERE entry_type='payout_disbursed'").pluck();
  if (status === 'pending') {
    expect(cash.all()).toEqual([11400]);
    expect(ledger.all()).toEqual([-11400]);
    expect((await pay(replacement, {})).status).toBe(409);
    expect((await pay(original, { idempotencyKey: 'original-key' })).status).toBe(200);
    expect(payout).toHaveBeenCalledTimes(1);
    const statement = await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } });
    expect(await statement.json()).toMatchObject({ summary: { recoverableFromSellerAgorot: 2850, reconciliationDiffAgorot: 0 } });
  } else {
    expect(cash.all()).toEqual([]);
    expect(ledger.all()).toEqual([]);
    expect((await pay(replacement, { idempotencyKey: 'new-authorized-key' })).status).toBe(200);
    expect(cash.all()).toEqual([8550]);
  }
  await sale(other);
  const independent = await batch(other);
  const request = { idempotencyKey: 'independent-key' };
  expect((await pay(independent, request)).status).toBe(200);
  expect((await pay(independent, request)).status).toBe(200);
  expect(payout).toHaveBeenCalledTimes(status === 'pending' ? 2 : 3);
});

it.each(['collection', 'inspection', 'refund'])('records a verified %s after rollback without calling the provider again', async kind => {
  const { app, admin, buyer, seller, sqlite, post, sale } = await setup();
  let route: string;
  let body: object;
  if (kind === 'inspection') {
    const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطال للفحص' });
    const inspect = await post('listings/' + item.listingId + '/inspections/request', { variantId: item.variantId }, buyer.cookie);
    const id = (await inspect.json() as { inspection: { id: string } }).inspection.id;
    await post('seller/inspections/' + id + '/confirm', {}, seller.cookie);
    await post('admin/inspections/' + id + '/report', { finding: 'match', reportNotes: 'مطابق تماماً' });
    route = 'admin/inspections/' + id + '/collect-fee';
    body = { actualCollectedAgorot: 500, custodian: 'shop' };
  } else {
    const order = await sale(seller, kind === 'collection');
    route = 'admin/orders/' + order + (kind === 'collection' ? '/handover' : '/partial-refund');
    body = kind === 'collection' ? { actualCollectedAgorot: 12000, custodian: 'shop', deliveryFeeAgorot: 0 }
      : { reason: 'تعويض عن عيب في القطعة', principalAgorot: 3000 };
  }
  const spy = vi.spyOn(SimulatedCashCollectionAdapter.prototype, kind === 'refund' ? 'recordBuyerRefund' : 'recordCollection');
  app.onError((err, c) => {
    if (!err.message.includes('recording interrupted')) throw err;
    return c.json({ error: err.message }, 500);
  });
  sqlite.exec("CREATE TRIGGER stop_cash BEFORE INSERT ON cash_collection_events BEGIN SELECT RAISE(ABORT,'recording interrupted'); END;");
  const request = { ...body, idempotencyKey: 'retry-same' };
  expect((await post(route, request)).status).toBe(500);
  sqlite.exec('DROP TRIGGER stop_cash');
  const attempt = sqlite.prepare("SELECT id, amount_agorot, provider_ref FROM financial_operations WHERE status='pending'")
    .get() as { id: string; amount_agorot: number; provider_ref: string };
  const url = 'admin/payment-review/' + attempt.id;
  const confirm = { outcome: 'paid', receipt: attempt.provider_ref, amountAgorot: attempt.amount_agorot,
    reason: 'تحققنا من الدفعة', evidence: 'receipt-123' };
  const result = await post(url, confirm);
  expect(result.status, await result.clone().text()).toBe(200);
  expect((await post(url, confirm)).status).toBe(409);
  expect((await post(route, request)).status).toBe(200);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(sqlite.prepare('SELECT actual_agorot FROM cash_collection_events WHERE operation_id=?').pluck().all(attempt.id))
    .toEqual([attempt.amount_agorot]);
  expect(() => sqlite.exec('DELETE FROM payment_reviews')).toThrow('immutable review');
});

const evidence = { reason: 'تمت مطابقة السجل مع كشف الحساب', evidence: 'bank-456' };

it.each(['order_collection', 'buyer_refund', 'inspection_fee_collection'] as const)('keeps legacy %s locked without request details', async type => {
  const { sqlite, post, bundle } = await setup();
  sqlite.prepare(`INSERT INTO financial_operations
    (id,idempotency_key,operation_type,entity_id,status,amount_agorot,created_at)
    VALUES ('old','original',?,'unverified','failed',100,CURRENT_TIMESTAMP)`).run(type);
  const url = 'admin/payment-review/old';
  expect((await post(url, { ...evidence, outcome: 'unknown' })).status).toBe(200);
  expect((await post(url, { ...evidence, outcome: 'unpaid' })).status).toBe(409);
  const provider = vi.fn(async () => ({ receiptRef: 'unreachable' }));
  const retry = await executeIdempotentFinancialOp({
    ...bundle, operationType: type, entityId: 'unverified', request: {}, idempotencyKey: 'fresh-key',
    nowIso: '2026-12-18T10:00:00Z', prepareTx: () => ({ ok: true, data: { amountAgorot: 100 } }),
    runExternal: provider, commitTx: () => ({ ok: true }),
  });
  expect(retry).toMatchObject({ ok: false, status: 409 });
  expect(provider).not.toHaveBeenCalled();
  sqlite.prepare("UPDATE financial_operations SET result_json=? WHERE id='old'").run('{broken');
  expect((await post(url, { ...evidence, outcome: 'unpaid' })).status).toBe(409);
  expect(sqlite.prepare('SELECT status FROM financial_operations').pluck().get()).toBe('failed');
  expect(sqlite.prepare('SELECT outcome FROM payment_reviews').pluck().all()).toEqual(['unknown']);
});

it('preserves a direct courier order until interrupted collection is recorded', async () => {
  const { app, post, sale, seller, sqlite } = await setup();
  const id = await sale(seller, false, true);
  app.onError((err, c) => {
    if (!err.message.includes('interrupted')) throw err;
    return c.json({}, 500);
  });
  sqlite.exec("CREATE TRIGGER stop_cash BEFORE INSERT ON cash_collection_events BEGIN SELECT RAISE(ABORT,'interrupted'); END;");
  const body = { custodian: 'courier', actualCollectedAgorot: 14000, deliveryFeeAgorot: 2000 };
  expect((await post('admin/orders/' + id + '/handover', body)).status).toBe(500);
  sqlite.exec('DROP TRIGGER stop_cash');
  const cancel = await post('seller/orders/' + id + '/cancel', { reason: 'إلغاء الطلب' }, seller.cookie);
  expect(cancel.status).toBe(409);
  const op = sqlite.prepare('SELECT id, provider_ref FROM financial_operations').get() as { id: string; provider_ref: string };
  expect((await post('admin/payment-review/' + op.id, {
    ...evidence, outcome: 'paid', receipt: op.provider_ref, amountAgorot: 14000,
  })).status).toBe(200);
  expect(sqlite.prepare('SELECT payment_status FROM orders WHERE id=?').pluck().get(id)).toBe('collected');
});

it('keeps disjoint ready allocations payable after another payout is confirmed', async () => {
  const { post, pay, sale, seller, sqlite, batch } = await setup();
  await sale(seller);
  const first = await batch(seller);
  await sale(seller);
  const second = await batch(seller);
  sqlite.prepare(`INSERT INTO financial_operations
    (id,idempotency_key,operation_type,entity_id,status,amount_agorot,created_at)
    VALUES ('late','late-key','seller_payout',?,'failed',11400,CURRENT_TIMESTAMP)`).run(second);
  expect((await post('admin/payment-review/late', {
    ...evidence, outcome: 'paid', receipt: 'receipt-late', amountAgorot: 11400,
  })).status).toBe(200);
  expect(sqlite.prepare('SELECT status FROM weekly_settlements WHERE id=?').pluck().get(first)).toBe('ready');
  expect((await pay(first, {})).status).toBe(200);
});

it.each(['cash', 'bank'])('requires evidence for %s sales, refunds and payouts without simulation', async method => {
  const { sale, seller, post, batch, pay, payout, advanceHours, sqlite } = await setup(true);
  const id = await sale(seller, true);
  const route = 'admin/orders/' + id;
  const amount = { custodian: 'shop', actualCollectedAgorot: 12000 };
  const receiptRef = method + ':TX-101';
  expect((await post(route + '/handover', amount)).status).toBe(400);
  expect((await post(route + '/handover', { ...amount, receiptRef })).status).toBe(200);
  expect((await post(route + '/handover', { ...amount, receiptRef })).status).toBe(200);
  const refund = { reason: 'تعديل السعر', principalAgorot: 1000, actualRefundedAgorot: 1000 };
  expect((await post(route + '/partial-refund', refund)).status).toBe(400);
  expect((await post(route + '/partial-refund', { ...refund, receiptRef })).status).toBe(409);
  // Case, internal whitespace, bidi mark, and Arabic digit variants must all collide as duplicates.
  for (const variant of [
    `${method}:tx-101`,
    `${method}:TX - 101`,
    `${method}:TX-101\u200E`,
    `${method}:TX-١٠١`,
  ]) {
    expect((await post(route + '/partial-refund', { ...refund, receiptRef: variant })).status).toBe(409);
  }
  expect((await post(route + '/partial-refund', { ...refund, receiptRef: `  ${method}:RET-101  ` })).status).toBe(200);
  advanceHours(25);
  const payoutId = await batch(seller);
  expect((await pay(payoutId, {})).status).toBe(400);
  expect((await pay(payoutId, { receiptRef: 'bank:wrong' })).status).toBe(409);
  expect((await pay(payoutId, { receiptRef: '  cash:PAY-101  ' })).status).toBe(200);
  expect(payout).not.toHaveBeenCalled();
  const channels = sqlite.prepare('SELECT payment_channel FROM cash_collection_events ORDER BY rowid').pluck().all();
  expect(channels).toEqual([method, method, 'cash']);
});

it('hashes idempotent requests independent of JSON key order', async () => {
  const { sale, seller, post } = await setup(true);
  const id = await sale(seller, true);
  const route = 'admin/orders/' + id + '/handover';
  const r1 = await post(route, { custodian: 'shop', actualCollectedAgorot: 12000, receiptRef: 'bank:ORD-1', idempotencyKey: 'key-order-test' });
  const r2 = await post(route, { idempotencyKey: 'key-order-test', receiptRef: 'bank:ORD-1', actualCollectedAgorot: 12000, custodian: 'shop' });
  expect(r1.status).toBe(200);
  expect(r2.status).toBe(200);
});

it('validates cash:/bank: receipt format in payment review when staffReceipts is enabled', async () => {
  const { sale, seller, post, sqlite } = await setup(true);
  const id = await sale(seller, true);
  const request = { custodian: 'shop', actualCollectedAgorot: 12000, receiptRef: 'cash:STUCK-1', deliveryFeeAgorot: 0 };
  const opId = 'fop_review_staff_fmt';
  const crypto = await import('node:crypto');
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex');
  sqlite.prepare(`INSERT INTO financial_operations
    (id, idempotency_key, operation_type, entity_id, status, amount_agorot, error_text, result_json, created_at)
    VALUES (?, 'stuck-fmt-key', 'order_collection', ?, 'pending', 12000, 'interrupted', ?, '2026-12-20T00:00:00.000Z')`)
    .run(opId, id, JSON.stringify({ requestHash, request }));
  const bad = await post('admin/payment-review/' + opId, {
    outcome: 'paid', evidence: 'bank-stmt-1', reason: 'checked', receipt: 'BADFORMAT', amountAgorot: 12000,
  });
  expect(bad.status).toBe(400);
});
