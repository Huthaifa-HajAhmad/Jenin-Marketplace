import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import {
  createApprovedTestListing, createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function managedSale() {
  const { app, bundle, advanceHours } = createIsolatedNotificationApp(handles);
  const { sqlite } = bundle;
  const staff = await verifyTestUser(app, '+970599000011', 'مشرف');
  sqlite.prepare("UPDATE users SET role='staff' WHERE id=?").run(staff.userId);
  const seller = await verifyTestUser(app, '+970599000012', 'البائع');
  const buyer = await verifyTestUser(app, '+970599000013', 'المشتري');
  const item = await createApprovedTestListing(app, staff.cookie, seller.cookie, {
    titleAr: 'بنطال للبيع بإدارة المحل', managed: true,
  });
  async function post(user: typeof staff, url: string, body: object, status = 200) {
    const response = await app.request('/api/' + url, {
      method: 'POST', headers: { Cookie: user.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status, url + ' ' + await response.clone().text()).toBe(status);
    return response;
  }
  return { staff, seller, buyer, item, post, sqlite, advanceHours, app };
}

async function purchase(existing?: Awaited<ReturnType<typeof managedSale>>) {
  const sale = existing ?? await managedSale();
  const { staff, buyer, item, post } = sale;
  const start = await post(buyer, 'checkout/start', {
    fulfillmentMethod: 'shop_pickup', items: [{ ...item, quantity: 1 }],
  }, 201);
  const { checkoutSessionId } = await start.json() as { checkoutSessionId: string };
  const submitted = await post(buyer, 'checkout/' + checkoutSessionId + '/submit', {}, 201);
  const orderId = (await submitted.json() as { orders: { id: string }[] }).orders[0]!.id;
  const adminOrder = 'admin/orders/' + orderId;
  await post(staff, adminOrder + '/handover', {
    custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 0,
  });
  async function complain() {
    const response = await post(buyer, 'disputes', {
      orderId, reason: 'undisclosed_defect', requestedRemedy: 'full_refund',
      detailsAr: 'يوجد عيب في البطانة الداخلية لم يذكر في الإعلان.',
    }, 201);
    return 'disputes/' + (await response.json() as { dispute: { id: string } }).dispute.id;
  }
  return { ...sale, complain, adminOrder };
}

it('keeps the seller price at intake and reserves offer responses for the seller', async () => {
  const { item, buyer, staff, seller, post, sqlite } = await managedSale();
  expect(sqlite.prepare('SELECT price_agorot FROM listings WHERE id=?').pluck().get(item.listingId)).toBe(12000);
  const response = await post(buyer, 'listings/' + item.listingId + '/offers', {
    variantId: item.variantId, offeredPriceAgorot: 10000,
  }, 201);
  const { offer } = await response.json() as { offer: { id: string } };
  const route = 'offers/' + offer.id + '/respond';
  await post(staff, route, { action: 'accept' }, 403);
  await post(staff, route, { action: 'counter', counterPriceAgorot: 11000 }, 403);
  await post(seller, route, { action: 'accept' });
});

const refund = { reason: 'استرداد قيمة القطعة' };
it.each(['full-refund', 'partial-refund'])('blocks unapproved managed %s before any reversal', async action => {
  const { staff, adminOrder, post, sqlite } = await purchase();
  const body = action === 'full-refund' ? refund : { ...refund, principalAgorot: 3000 };
  await post(staff, adminOrder + '/' + action, body, 409);
  expect(sqlite.prepare('SELECT * FROM refund_allocations').all()).toEqual([]);
  expect(sqlite.prepare("SELECT * FROM cash_collection_events WHERE event_type='buyer_refund'").all()).toEqual([]);
  expect(sqlite.prepare("SELECT * FROM ledger_entries WHERE entry_type LIKE '%refund%'").all()).toEqual([]);
});

it('requires the seller to accept a buyer proposal before staff records the voluntary refund', async () => {
  const { complain, staff, buyer, seller, post, adminOrder } = await purchase();
  const route = await complain();
  await post(buyer, route + '/responses', {
    kind: 'agreement_proposal', bodyAr: 'أطلب استرداد كامل المبلغ مقابل الإرجاع.',
    proposedRemedy: 'full_refund', proposedAmountAgorot: 12000,
  }, 201);
  const acceptance = { confirmationNoteAr: 'أوافق على الاسترداد الكامل.' };
  await post(staff, route + '/agreement/accept', acceptance, 403);
  await post(seller, route + '/agreement/accept', acceptance);
  await post(staff, adminOrder + '/full-refund', refund);
});

it('allows independent platform adjudication after the response window', async () => {
  const { complain, staff, post, advanceHours, adminOrder } = await purchase();
  const route = await complain();
  advanceHours(49);
  await post(staff, 'admin/' + route + '/decide', {
    decidedRemedy: 'full_refund', decidedRefundAgorot: 12000,
    decisionSummaryAr: 'ثبت وجود العيب بعد التحقق ويستحق المشتري استرداداً كاملاً.',
  });
  await post(staff, adminOrder + '/full-refund', refund);
});

const partial = { ...refund, principalAgorot: 3000, idempotencyKey: 'managed-refund-1' };
async function agreedPartial() {
  const sale = await purchase();
  const { complain, seller, buyer, post, adminOrder, staff } = sale;
  const route = await complain();
  await post(staff, adminOrder + '/partial-refund', partial, 409);
  await post(seller, route + '/responses', {
    kind: 'agreement_proposal', bodyAr: 'أقترح استرداداً جزئياً بقيمة ثلاثين شيكلاً.',
    proposedRemedy: 'partial_refund', proposedAmountAgorot: 3000,
  }, 201);
  await post(buyer, route + '/agreement/accept', { confirmationNoteAr: 'أوافق على التعويض المقترح.' });
  const first = await post(staff, adminOrder + '/partial-refund', partial);
  const retry = await post(staff, adminOrder + '/partial-refund', partial);
  expect(await retry.json()).toEqual(await first.json());
  return sale;
}

it.each(['full-refund', 'partial-refund', 'handover'])('rejects a partial refund key reused for a different %s request', async action => {
  const { staff, adminOrder, post, sqlite } = await agreedPartial();
  const body = action === 'handover'
    ? { custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 0 }
    : { ...refund, principalAgorot: 4000 };
  await post(staff, adminOrder + '/' + action, { ...body, idempotencyKey: partial.idempotencyKey }, 409);
  expect(sqlite.prepare('SELECT * FROM refund_allocations').all()).toHaveLength(1);
});

it('rejects a refund key from another order', async () => {
  const sale = await agreedPartial();
  const { staff, seller, app, post } = sale;
  const item = await createApprovedTestListing(app, staff.cookie, seller.cookie, {
    titleAr: 'بنطال آخر بإدارة المحل', managed: true,
  });
  const second = await purchase({ ...sale, item });
  await post(staff, second.adminOrder + '/partial-refund', partial, 409);
});

it.each(['decision', 'appeal'])('requires independent staff for a managed %s', async phase => {
  const { complain, seller, buyer, staff, sqlite, post, advanceHours, adminOrder } = await purchase();
  const route = await complain();
  advanceHours(49);
  sqlite.prepare("UPDATE users SET role='staff' WHERE id IN (?, ?)").run(seller.userId, buyer.userId);
  const decision = { decidedRemedy: 'dismissed', decisionSummaryAr: 'لم يتوفر دليل كاف لإثبات العيب.' };
  const decide = 'admin/' + route + '/decide';
  if (phase === 'decision') {
    await post(seller, decide, decision, 403);
    await post(buyer, decide, decision, 403);
  }
  await post(staff, decide, decision);
  await post(buyer, route + '/appeal', { reasonAr: 'أطلب مراجعة إضافية للقياسات المسجلة عند الاستلام.' });
  const resolve = 'admin/' + route + '/appeal-decision';
  const ruling = {
    outcome: 'overturned', decidedRemedy: 'partial_refund', decidedRefundAgorot: 3000,
    appealDecisionAr: 'ثبت وجود عيب يستحق استرداداً جزئياً بعد مراجعة الأدلة.',
  };
  if (phase === 'appeal') {
    await post(seller, resolve, ruling, 403);
    await post(buyer, resolve, ruling, 403);
  }
  await post(staff, resolve, ruling);
  await post(staff, adminOrder + '/partial-refund', partial);
});
