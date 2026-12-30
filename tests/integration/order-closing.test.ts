import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createApprovedTestListing, type IsolatedHandle } from './dv05b-test-helpers';
import { PARCEL_FEE, setupOrders, setupParcel } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const DAY = 24;

/** A paid-at-the-shop order whose item already arrived there. */
async function waitingAtShop() {
  const base = await setupOrders(handles);
  const { order, send, seller, admin, bundle } = base;
  bundle.sqlite.exec("UPDATE sessions SET expires_at='2099-01-01T00:00:00.000Z'");
  const { orders: [first] } = await order('shop_pickup');
  await send('POST', `seller/orders/${first!.id}/confirm`, seller.cookie);
  expect((await send('POST', `admin/orders/${first!.id}/arrive-hub`, admin.cookie)).status).toBe(200);
  const row = () => bundle.sqlite.prepare('SELECT * FROM orders WHERE id=?').get(first!.id) as Record<string, unknown>;
  const reserved = () => bundle.sqlite.prepare("SELECT count(*) FROM inventory_reservations WHERE order_id=? AND status='active'").pluck().get(first!.id);
  const close = (cause: string, cookie = admin.cookie) => send('POST', `admin/orders/${first!.id}/close`, cookie, { cause });
  return { ...base, id: first!.id, row, reserved, close };
}

/** An order for an item the shop holds for its owner, so it is ready to collect at once. */
async function managedOrder(fulfillmentMethod: 'shop_pickup' | 'direct_courier') {
  const base = await setupOrders(handles);
  const { app, admin, seller, buyer, send, submit } = base;
  const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
    titleAr: 'فستان لدى المحل', managed: true, fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
  });
  const started = await send('POST', 'checkout/start', buyer.cookie, { fulfillmentMethod, items: [{ ...item, quantity: 1 }] });
  const { checkoutSessionId } = (await started.json()) as { checkoutSessionId: string };
  const delivery = fulfillmentMethod === 'shop_pickup' ? {} : { delivery: { town: 'يعبد', landmark: 'الشارع الرئيسي' } };
  const { orders } = (await (await submit(checkoutSessionId, delivery)).json()) as { orders: Array<{ id: string }> };
  return { ...base, id: orders[0]!.id };
}

describe('an order nobody collected', () => {
  it('is closed by staff once the collection time is over, and the item can be sold again', async () => {
    const { close, advanceHours, row, reserved, bundle, buyer } = await waitingAtShop();
    expect(reserved()).toBe(1);
    advanceHours(7 * DAY + 1);
    expect((await close('no_show')).status).toBe(200);
    expect(row()).toMatchObject({ status: 'cancelled', custody_status: 'cancelled', payment_status: 'outstanding', cancellation_type: 'not_collected' });
    expect(reserved()).toBe(0);
    // No money was taken, so none may appear in the books.
    expect(bundle.sqlite.prepare('SELECT count(*) FROM cash_collection_events').pluck().get()).toBe(0);
    expect(bundle.sqlite.prepare('SELECT event_type FROM buyer_reliability_events WHERE buyer_id=?').pluck().all(buyer.userId)).toEqual(['no_show']);
  });

  it('is not blamed on the buyer while they still have time to collect', async () => {
    const { close, advanceHours, row, bundle } = await waitingAtShop();
    advanceHours(3 * DAY);
    expect((await close('no_show')).status).toBe(409);
    expect(row()).toMatchObject({ status: 'ready_for_handover' });
    expect((await close('buyer_request')).status).toBe(200);
    expect(bundle.sqlite.prepare('SELECT count(*) FROM buyer_reliability_events').pluck().get()).toBe(0);
  });

  it('tells the seller that the item is still at the shop', async () => {
    const { close, bundle, seller, id } = await waitingAtShop();
    await close('buyer_request');
    const body = bundle.sqlite.prepare(`SELECT body_ar FROM notification_events
      WHERE recipient_user_id=? AND entity_id=? AND payload_json LIKE '%"status":"cancelled"%'`).pluck().get(seller.userId, id);
    expect(body).toContain('في المحل');
  });

  it('can be closed only by staff, only with a known cause, and only once', async () => {
    const { close, buyer, seller } = await waitingAtShop();
    expect((await close('buyer_request', buyer.cookie)).status).toBe(403);
    expect((await close('buyer_request', seller.cookie)).status).toBe(403);
    expect((await close('because')).status).toBe(400);
    expect((await close('buyer_request')).status).toBe(200);
    expect((await close('buyer_request')).status).toBe(409);
  });

  it('is never closed after the money was collected, or while a payment is being recorded', async () => {
    const { close, send, admin, id, row, bundle } = await waitingAtShop();
    bundle.sqlite.prepare(`INSERT INTO financial_operations (id, idempotency_key, operation_type, entity_id, status, amount_agorot, created_at)
      VALUES ('op','key','order_collection',?,'pending',12000,'2026-12-10T10:00:00.000Z')`).run(id);
    expect((await close('buyer_request')).status).toBe(409);
    bundle.sqlite.exec("DELETE FROM financial_operations");
    const paid = await send('POST', `admin/orders/${id}/handover`, admin.cookie, {
      custodian: 'shop', actualCollectedAgorot: row().subtotal_agorot, deliveryFeeAgorot: 0,
    });
    expect(paid.status).toBe(200);
    expect((await close('buyer_request')).status).toBe(409);
  });

  it('shows staff until when the buyer may collect', async () => {
    const { read, admin, id } = await waitingAtShop();
    const { items } = await read<{ items: Array<{ id: string; collectionExpiresAt: string | null }> }>('admin/orders', admin.cookie);
    expect(items.find((item) => item.id === id)?.collectionExpiresAt).toBe('2026-12-17T10:00:00.000Z');
  });
});

describe('an item the shop already holds', () => {
  it('can be cancelled by the buyer until it is collected', async () => {
    const { id, send, buyer, status, bundle } = await managedOrder('shop_pickup');
    expect(status(id)).toBe('ready_for_handover');
    expect((await send('POST', `orders/${id}/cancel`, buyer.cookie)).status).toBe(200);
    expect(bundle.sqlite.prepare("SELECT count(*) FROM inventory_reservations WHERE order_id=? AND status='active'").pluck().get(id)).toBe(0);
  });

  it('is cancelled through the shop when a courier may already have it', async () => {
    const { id, send, buyer, admin } = await managedOrder('direct_courier');
    expect((await send('POST', `orders/${id}/cancel`, buyer.cookie)).status).toBe(409);
    expect((await send('POST', `admin/orders/${id}/close`, admin.cookie, { cause: 'no_show' })).status).toBe(200);
  });
});

it('keeps one delivery fee for the parcel when staff close the order that carried it', async () => {
  const { payer, second, third, fee, onlyArrived, send, admin } = await setupParcel(handles);
  await onlyArrived(payer);
  expect((await send('POST', `admin/orders/${payer.id}/close`, admin.cookie, { cause: 'item_problem' })).status).toBe(200);
  expect(fee(payer.id)).toBe(0);
  expect(Number(fee(second.id)) + Number(fee(third.id))).toBe(PARCEL_FEE);
});

it('gives staff the orders page by page, with open and finished ones apart', async () => {
  const { order, adminOrders, read, send, admin } = await setupOrders(handles);
  for (let i = 0; i < 3; i++) await order('shop_pickup');
  const [newest, middle, oldest] = await adminOrders();
  await send('POST', `admin/orders/${middle!.id}/close`, admin.cookie, { cause: 'item_problem' });
  const page = async (query: string) => {
    const { items, total } = await read<{ items: Array<{ id: string }>; total: number }>(`admin/orders?${query}`, admin.cookie);
    return { ids: items.map((item) => item.id), total };
  };
  expect(await page('state=open&limit=1')).toEqual({ ids: [newest!.id], total: 2 });
  expect(await page('state=open&limit=1&offset=1')).toEqual({ ids: [oldest!.id], total: 2 });
  expect(await page('state=finished')).toEqual({ ids: [middle!.id], total: 1 });
  expect((await send('GET', 'admin/orders?limit=5000', admin.cookie)).status).toBe(400);
});
