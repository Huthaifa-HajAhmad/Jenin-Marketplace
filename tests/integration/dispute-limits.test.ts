import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { IsolatedHandle } from './dv05b-test-helpers';
import { setupOrders } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const COMPLAINT = { reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'يوجد تمزق واضح لم يُذكر في الإعلان' };

async function setup() {
  const base = await setupOrders(handles);
  const { order, send, read, seller, buyer, admin, bundle } = base;
  bundle.sqlite.exec("UPDATE sessions SET expires_at='2099-01-01T00:00:00.000Z'");
  /** An order that is paid and collected. Its return window is 24 hours. */
  async function sold() {
    const { orders: [first] } = await order('shop_pickup');
    const id = first!.id;
    await send('POST', `seller/orders/${id}/confirm`, seller.cookie);
    await send('POST', `admin/orders/${id}/arrive-hub`, admin.cookie);
    const paid = await send('POST', `admin/orders/${id}/handover`, admin.cookie, { custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 0 });
    expect(paid.status).toBe(200);
    return id;
  }
  const complain = (orderId: string, cookie = buyer.cookie) => send('POST', 'disputes', cookie, { orderId, ...COMPLAINT });
  const offered = async (orderId: string, cookie = buyer.cookie) =>
    (await read<{ items: Array<{ id: string; canOpenDispute: boolean }> }>('disputes/orders', cookie)).items.find((o) => o.id === orderId)?.canOpenDispute;
  const settle = () => send('POST', 'admin/settlements/run-weekly', admin.cookie, { sellerId: seller.userId });
  const batches = () => bundle.sqlite.prepare('SELECT status, payable_agorot FROM weekly_settlements ORDER BY created_at, rowid').all();
  return { ...base, sold, complain, offered, settle, batches };
}

describe('a complaint', () => {
  it('can be opened until the return window of the order ends, and by staff also later', async () => {
    const { sold, complain, offered, advanceHours, admin, seller } = await setup();
    const early = await sold();
    const late = await sold();
    advanceHours(23);
    expect(await offered(early)).toBe(true);
    expect((await complain(early)).status).toBe(201);
    advanceHours(2);
    expect(await offered(late)).toBe(false);
    expect((await complain(late)).status).toBe(409);
    expect((await complain(late, seller.cookie)).status).toBe(409);
    expect(await offered(late, admin.cookie)).toBe(true);
    expect((await complain(late, admin.cookie)).status).toBe(201);
  });

  it('is judged once: after the decision only an appeal or staff can bring it back', async () => {
    const { sold, complain, offered, bundle, admin } = await setup();
    const id = await sold();
    expect((await complain(id)).status).toBe(201);
    bundle.sqlite.exec("UPDATE dispute_cases SET status='final_closed'; UPDATE orders SET is_disputed=0;");
    expect(await offered(id)).toBe(false);
    expect((await complain(id)).status).toBe(409);
    expect((await complain(id, admin.cookie)).status).toBe(201);
  });
});

describe('the weekly payout of a seller', () => {
  it('stays ready when another order, still inside its return window, is disputed', async () => {
    const { sold, complain, settle, batches, advanceHours } = await setup();
    await sold();
    advanceHours(25);
    expect((await settle()).status).toBe(201);
    const fresh = await sold();
    expect((await complain(fresh)).status).toBe(201);
    expect(batches()).toMatchObject([{ status: 'ready' }]);
  });

  it('is prepared again with the held amount subtracted when the disputed order was already paid out', async () => {
    const { sold, complain, settle, batches, advanceHours, admin, bundle, send } = await setup();
    const paidOut = await sold();
    advanceHours(25);
    await settle();
    const pay = () => send('POST', `admin/settlements/${bundle.sqlite.prepare("SELECT id FROM weekly_settlements WHERE status='ready'").pluck().get()}/mark-paid`, admin.cookie);
    expect((await pay()).status).toBe(200);
    await sold();
    advanceHours(25);
    await settle();
    expect((await complain(paidOut, admin.cookie)).status).toBe(201);
    expect(batches()).toMatchObject([{ status: 'paid' }, { status: 'invalidated' }]);
    await sold();
    advanceHours(25);
    await settle();
    // Two unpaid orders minus the held one.
    expect(batches()[2]).toEqual({ status: 'ready', payable_agorot: 11400 });
    expect((await pay()).status).toBe(200);
  });

  it('is prepared again when the disputed order is inside it', async () => {
    const { sold, complain, settle, batches, advanceHours, admin } = await setup();
    const id = await sold();
    advanceHours(25);
    await settle();
    expect((await complain(id, admin.cookie)).status).toBe(201);
    expect(batches()).toMatchObject([{ status: 'invalidated' }]);
  });

  it('closes a refunded order whose sums cancel out, without paying anybody', async () => {
    const { sold, settle, batches, advanceHours, send, admin, read, bundle } = await setup();
    const id = await sold();
    expect((await send('POST', `admin/orders/${id}/full-refund`, admin.cookie, { reason: 'استرداد كامل للطلب' })).status).toBe(200);
    advanceHours(25);
    const waiting = async () => (await read<{ eligibleSellers: unknown[] }>('admin/settlements', admin.cookie)).eligibleSellers.length;
    expect(await waiting()).toBe(1);
    expect((await settle()).status).toBe(201);
    expect(batches()).toEqual([{ status: 'paid', payable_agorot: 0 }]);
    expect(bundle.sqlite.prepare("SELECT count(*) FROM cash_collection_events WHERE event_type='seller_payout'").pluck().get()).toBe(0);
    expect(await waiting()).toBe(0);
    // Nothing will be paid, so the seller must not hear that a payout is ready.
    expect(bundle.sqlite.prepare("SELECT count(*) FROM notification_events WHERE event_type='payout_ready'").pluck().get()).toBe(0);
    // The books must still agree, or the next payout would be refused.
    await sold();
    advanceHours(25);
    expect((await settle()).status).toBe(201);
    expect(batches()).toMatchObject([{ status: 'paid' }, { status: 'ready' }]);
  });
});
