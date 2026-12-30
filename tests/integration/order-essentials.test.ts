import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { runMigrations } from '../../src/server/db/migrations';
import { createApp } from '../../src/server/http/app';
import type { IsolatedHandle } from './dv05b-test-helpers';
import { DELIVERY, setupOrders } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
const setup = () => setupOrders(handles);

describe('delivery details', () => {
  it('asks for the address before a delivery order is sent, and keeps the hold so the buyer can answer', async () => {
    const { start, submit, bundle, seller, seller2 } = await setup();
    const session = await start('hub_delivery', [seller, seller2]);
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

  it('refuses "another town" as the name of a town', async () => {
    const { start, submit, seller, seller2 } = await setup();
    const session = await start('hub_delivery', [seller, seller2]);
    expect((await submit(session.checkoutSessionId, { delivery: { ...DELIVERY, town: 'أخرى' } })).status).toBe(400);
  });

  it('accepts an empty body for a pickup but refuses a broken one', async () => {
    const { app, start, buyer } = await setup();
    const { checkoutSessionId } = await start('shop_pickup');
    const post = (body?: string) => app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST', headers: { Cookie: buyer.cookie, 'Content-Type': 'application/json' }, body,
    });
    expect((await post('{"delivery":')).status).toBe(400);
    expect((await post()).status).toBe(201);
  });

  it('shows staff where to deliver and whom to call, and never tells the seller', async () => {
    const { order, adminOrders, read, seller, seller2, start, submit } = await setup();
    const { orders } = await order('hub_delivery', [seller, seller2]);
    const rows = await adminOrders();
    expect(rows.find((r) => r.id === orders[0]!.id)).toMatchObject({ id: orders[0]!.id, buyerAlias: 'سلمى', delivery: { ...DELIVERY, phone: '+970599111004' } });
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
    const { orders } = await order('direct_courier');
    expect((await send('POST', `orders/${orders[0]!.id}/cancel`, buyer.cookie)).status).toBe(200);
    expect((await adminOrders())[0]!.delivery).toBeNull();
    expect((await send('DELETE', 'auth/account', buyer.cookie, { confirm: true })).status).toBe(200);
    expect(bundle.sqlite.prepare('SELECT count(*) FROM delivery_details').pluck().get()).toBe(0);
  });

  it('hides the address after the delivery is completed', async () => {
    const { order, adminOrders, send, seller, admin, status } = await setup();
    const { orders: [first] } = await order('direct_courier');
    await send('POST', `seller/orders/${first!.id}/confirm`, seller.cookie);
    expect((await adminOrders())[0]!.delivery).not.toBeNull();
    await send('POST', `admin/orders/${first!.id}/handover`, admin.cookie, {
      custodian: 'courier', actualCollectedAgorot: first!.subtotalAgorot + first!.quotedDeliveryFeeAgorot, deliveryFeeAgorot: first!.quotedDeliveryFeeAgorot,
    });
    expect(status(first!.id)).toBe('completed');
    expect((await adminOrders())[0]!.delivery).toBeNull();
  });

  it('adds the new tables to a database that already has open orders', async () => {
    const { order, adminOrders, bundle, start, submit } = await setup();
    const { orders: [old] } = await order('shop_pickup');
    bundle.sqlite.exec('DROP TABLE delivery_details; DROP TABLE shop_details; DELETE FROM schema_migrations WHERE version=15;');
    expect(runMigrations(bundle.sqlite)).toEqual([15]);
    expect(await adminOrders()).toMatchObject([{ id: old!.id, delivery: null }]);
    const session = await start('direct_courier');
    expect((await submit(session.checkoutSessionId, { delivery: DELIVERY })).status).toBe(201);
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

  it('can be read before signing in, also while the market is open only by invitation', async () => {
    const { bundle, send, admin } = await setup();
    await send('PUT', 'admin/shop', admin.cookie, { ...SHOP, whatsapp: '0592222222' });
    const inviteOnly = createApp({
      db: bundle.db, sqlite: bundle.sqlite, config: { inviteOnly: true },
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(handles[0]!.tmpDir, 'uploads')),
    });
    const res = await inviteOnly.request('/api/shop');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ shop: SHOP, contact: { whatsapp: '+970592222222' } });
    expect((await inviteOnly.request('/api/listings')).status).toBe(403);
  });

  it('is closed to buyers and ordinary staff, and refuses links that are not web pages', async () => {
    const { send, admin, buyer, seller, bundle } = await setup();
    bundle.sqlite.prepare("UPDATE users SET role='staff' WHERE id=?").run(seller.userId);
    expect((await send('PUT', 'admin/shop', buyer.cookie, SHOP)).status).toBe(403);
    expect((await send('PUT', 'admin/shop', seller.cookie, SHOP)).status).toBe(403);
    expect((await send('PUT', 'admin/shop', admin.cookie, { ...SHOP, mapUrl: 'javascript:alert(1)' })).status).toBe(400);
    for (const mapUrl of ['https://maps', 'https://.', 'https://maps.', 'https://.maps']) {
      expect((await send('PUT', 'admin/shop', admin.cookie, { ...SHOP, mapUrl })).status).toBe(400);
    }
  });
});
