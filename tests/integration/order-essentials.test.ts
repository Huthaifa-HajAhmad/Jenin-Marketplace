import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createApprovedTestListing, createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle } from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const DELIVERY = { town: 'يعبد', landmark: 'الشارع الرئيسي، فوق صيدلية النور' };
type Method = 'shop_pickup' | 'hub_delivery' | 'direct_courier';
interface AdminOrder { id: string; buyerAlias: string; delivery: { town: string; landmark: string; phone: string } | null }

async function setup() {
  const { app, bundle, advanceHours } = createIsolatedNotificationApp(handles);
  const admin = await verifyTestUser(app, '+970599111001', 'مشرف');
  const seller = await verifyTestUser(app, '+970599111002', 'بائع');
  const seller2 = await verifyTestUser(app, '+970599111003', 'بائعة');
  const buyer = await verifyTestUser(app, '+970599111004', 'سلمى');
  bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
  const send = (method: string, route: string, cookie: string, body: unknown = {}) => app.request(`/api/${route}`, {
    method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const read = async <T>(route: string, cookie: string) => (await (await send('GET', route, cookie)).json()) as T;

  async function start(fulfillmentMethod: Method, owners = [seller]) {
    const items = [];
    for (const owner of owners) {
      const item = await createApprovedTestListing(app, admin.cookie, owner.cookie, {
        titleAr: 'بنطال للبيع', fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
      });
      items.push({ ...item, quantity: 1 });
    }
    const res = await send('POST', 'checkout/start', buyer.cookie, { fulfillmentMethod, items });
    return (await res.json()) as { checkoutSessionId: string; fulfillmentMethod: Method };
  }
  const submit = (sessionId: string, body: unknown = {}) => send('POST', `checkout/${sessionId}/submit`, buyer.cookie, body);
  async function order(method: Method, owners = [seller]) {
    const res = await submit((await start(method, owners)).checkoutSessionId, method === 'shop_pickup' ? {} : { delivery: DELIVERY });
    expect(res.status).toBe(201);
    return ((await res.json()) as { checkoutGroupId: string; orders: Array<{ id: string; sellerId: string; quotedDeliveryFeeAgorot: number }> });
  }
  const adminOrders = async () => (await read<{ items: AdminOrder[] }>('admin/orders', admin.cookie)).items;
  const status = (id: string) => bundle.sqlite.prepare('SELECT status FROM orders WHERE id=?').pluck().get(id);
  return { app, bundle, advanceHours, admin, seller, seller2, buyer, send, read, start, submit, order, adminOrders, status };
}

describe('delivery details', () => {
  it('asks for the address before a delivery order is sent, and keeps the hold so the buyer can answer', async () => {
    const { start, submit, bundle } = await setup();
    const session = await start('hub_delivery');
    expect(session.fulfillmentMethod).toBe('hub_delivery');
    const refused = await submit(session.checkoutSessionId);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ code: 'DELIVERY_DETAILS_REQUIRED' });
    expect(bundle.sqlite.prepare('SELECT count(*) FROM orders').pluck().get()).toBe(0);
    expect((await submit(session.checkoutSessionId, { delivery: DELIVERY })).status).toBe(201);
  });

  it('refuses a contact number that cannot be called', async () => {
    const { start, submit } = await setup();
    const session = await start('direct_courier');
    const res = await submit(session.checkoutSessionId, { delivery: { ...DELIVERY, phone: '12345' } });
    expect(res.status).toBe(400);
  });

  it('shows staff where to deliver and whom to call, and never tells the seller', async () => {
    const { order, adminOrders, read, seller, start, submit } = await setup();
    const { orders } = await order('hub_delivery');
    const [row] = await adminOrders();
    expect(row).toMatchObject({ id: orders[0]!.id, buyerAlias: 'سلمى', delivery: { ...DELIVERY, phone: '+970599111004' } });
    const sellerView = JSON.stringify(await read('orders/seller', seller.cookie));
    expect(sellerView).not.toContain(DELIVERY.landmark);
    expect(sellerView).not.toContain('سلمى');

    const second = await start('direct_courier');
    await submit(second.checkoutSessionId, { delivery: { ...DELIVERY, phone: '٠٥٩٨٧٦٥٤٣٢' } });
    expect((await adminOrders()).map((o) => o.delivery?.phone)).toContain('+970598765432');
  });

  it('names the buyer of a pickup without showing a phone number', async () => {
    const { order, adminOrders } = await setup();
    await order('shop_pickup');
    expect((await adminOrders())[0]).toMatchObject({ buyerAlias: 'سلمى', delivery: null });
  });

  it('hides the address once the order is over and erases it with the account', async () => {
    const { order, adminOrders, send, buyer, bundle } = await setup();
    const { orders } = await order('hub_delivery');
    expect((await send('POST', `orders/${orders[0]!.id}/cancel`, buyer.cookie)).status).toBe(200);
    expect((await adminOrders())[0]!.delivery).toBeNull();
    expect((await send('DELETE', 'auth/account', buyer.cookie, { confirm: true })).status).toBe(200);
    expect(bundle.sqlite.prepare('SELECT count(*) FROM delivery_details').pluck().get()).toBe(0);
  });

  it('does not sell separate shipping to someone who collects from the shop', async () => {
    const { order, send, buyer, seller, admin, seller2, advanceHours } = await setup();
    const { checkoutGroupId, orders } = await order('shop_pickup', [seller, seller2]);
    const first = orders.find((o) => o.sellerId === seller.userId)!;
    await send('POST', `seller/orders/${first.id}/confirm`, seller.cookie);
    await send('POST', `admin/orders/${first.id}/arrive-hub`, admin.cookie);
    advanceHours(25);
    const choose = (body: unknown) => send('POST', `orders/groups/${checkoutGroupId}/delay-choice`, buyer.cookie, body);
    expect((await choose({ choice: 'split_delivery', consentGiven: true, consentedExtraFeeAgorot: 2000 })).status).toBe(400);
    expect((await choose({ choice: 'collect_available_now' })).status).toBe(200);
  });
});

describe('buyer cancellation', () => {
  it('lets the buyer cancel until the item reaches the shop, and frees the item', async () => {
    const { order, send, buyer, seller, admin, status, bundle } = await setup();
    const { orders: [early] } = await order('shop_pickup');
    await send('POST', `seller/orders/${early!.id}/confirm`, seller.cookie);
    expect((await send('POST', `orders/${early!.id}/cancel`, buyer.cookie)).status).toBe(200);
    expect(status(early!.id)).toBe('cancelled');
    expect(bundle.sqlite.prepare("SELECT count(*) FROM inventory_reservations WHERE order_id=? AND status='active'").pluck().get(early!.id)).toBe(0);

    const { orders: [late] } = await order('shop_pickup');
    await send('POST', `seller/orders/${late!.id}/confirm`, seller.cookie);
    await send('POST', `admin/orders/${late!.id}/arrive-hub`, admin.cookie);
    expect((await send('POST', `orders/${late!.id}/cancel`, buyer.cookie)).status).toBe(409);
  });

  it('stops a direct delivery cancellation once the seller confirmed, because the courier may be on the way', async () => {
    const { order, send, buyer, seller } = await setup();
    const { orders: [first] } = await order('direct_courier');
    await send('POST', `seller/orders/${first!.id}/confirm`, seller.cookie);
    expect((await send('POST', `orders/${first!.id}/cancel`, buyer.cookie)).status).toBe(409);
    // The older address must follow the same rule.
    expect((await send('POST', `seller/orders/${first!.id}/cancel`, buyer.cookie, { reason: 'غيّرت رأيي' })).status).toBe(409);
    expect((await send('POST', `seller/orders/${first!.id}/cancel`, seller.cookie, { reason: 'القطعة تالفة' })).status).toBe(200);
  });

  it('is only for the buyer of that order', async () => {
    const { order, send, seller2 } = await setup();
    const { orders: [first] } = await order('shop_pickup');
    expect((await send('POST', `orders/${first!.id}/cancel`, seller2.cookie)).status).toBe(403);
  });

  it('keeps the single parcel fee on the orders that still ship', async () => {
    const { order, send, buyer, seller, seller2, bundle } = await setup();
    const { orders } = await order('hub_delivery', [seller, seller2]);
    const payer = orders.find((o) => o.quotedDeliveryFeeAgorot > 0)!;
    const other = orders.find((o) => o.id !== payer.id)!;
    expect(other.quotedDeliveryFeeAgorot).toBe(0);
    await send('POST', `orders/${payer.id}/cancel`, buyer.cookie);
    const fee = (id: string) => bundle.sqlite.prepare('SELECT quoted_delivery_fee_agorot FROM orders WHERE id=?').pluck().get(id);
    expect([fee(payer.id), fee(other.id)]).toEqual([0, 2000]);
  });
});

describe('shop details', () => {
  const SHOP = { name: 'محل سوق جنين', address: 'شارع أبو بكر، جنين', hours: 'السبت إلى الخميس، 10:00 حتى 18:00' };

  it('starts empty, is written by the admin and read by members', async () => {
    const { send, read, admin, buyer } = await setup();
    expect(await read('shop', buyer.cookie)).toEqual({ shop: null, contact: { phone: null, whatsapp: null } });
    const saved = await send('PUT', 'admin/shop', admin.cookie, { ...SHOP, phone: '0599123456', whatsapp: '', mapUrl: 'https://maps.google.com/?q=32.46,35.30' });
    expect(saved.status).toBe(200);
    expect(await read('shop', buyer.cookie)).toMatchObject({
      shop: { ...SHOP, mapUrl: 'https://maps.google.com/?q=32.46,35.30' },
      contact: { phone: '+970599123456', whatsapp: null },
    });
  });

  it('is closed to buyers and ordinary staff, and refuses links that are not web pages', async () => {
    const { send, admin, buyer, seller, bundle } = await setup();
    bundle.sqlite.prepare("UPDATE users SET role='staff' WHERE id=?").run(seller.userId);
    expect((await send('PUT', 'admin/shop', buyer.cookie, SHOP)).status).toBe(403);
    expect((await send('PUT', 'admin/shop', seller.cookie, SHOP)).status).toBe(403);
    expect((await send('PUT', 'admin/shop', admin.cookie, { ...SHOP, mapUrl: 'javascript:alert(1)' })).status).toBe(400);
  });
});
