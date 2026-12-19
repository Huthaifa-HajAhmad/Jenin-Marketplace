import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import {
  createApprovedTestListing, createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle,
} from './dv05b-test-helpers';

type App = ReturnType<typeof createApp>;

async function post(app: App, Cookie: string, url: string, body = {}, status = 200) {
  const response = await app.request(url, {
    method: 'POST', headers: { Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  expect(response.status, url + ' ' + await response.clone().text()).toBe(status);
  return response;
}

async function populate(app: App, admin: string, seller: string, buyer: string) {
  async function order(titleAr: string) {
    const item = await createApprovedTestListing(app, admin, seller, { titleAr });
    const checkout = await post(app, buyer, '/api/checkout/start', {
      fulfillmentMethod: 'shop_pickup', items: [{ ...item, quantity: 1 }],
    }, 201);
    const { checkoutSessionId } = await checkout.json() as { checkoutSessionId: string };
    const result = await post(app, buyer, '/api/checkout/' + checkoutSessionId + '/submit', {}, 201);
    return (await result.json() as { orders: { id: string }[] }).orders[0]!.id;
  }
  const paid = await order('بنطال أزرق طويل');
  await post(app, seller, '/api/seller/orders/' + paid + '/confirm');
  await post(app, admin, '/api/admin/orders/' + paid + '/arrive-hub');
  await post(app, admin, '/api/admin/orders/' + paid + '/handover', {
    custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 0,
  });
  const complaint = await post(app, buyer, '/api/disputes', {
    orderId: paid, reason: 'undisclosed_defect', requestedRemedy: 'full_refund',
    detailsAr: 'تمزق واضح في البطانة الداخلية لم يذكره البائع في الإعلان.',
  }, 201);
  const { dispute } = await complaint.json() as { dispute: { id: string } };
  const active = await order('بنطال آخر للبيع');
  const gift = await createApprovedTestListing(app, admin, seller, {
    titleAr: 'بنطال للتبرع فقط', listingType: 'donation',
  });
  const donation = '/api/donations/listings/' + gift.listingId;
  const response = await post(app, buyer, donation + '/requests', { fulfillmentMethod: 'shop_pickup' }, 201);
  const { request } = await response.json() as { request: { id: string } };
  await post(app, seller, '/api/donations/requests/' + request.id + '/select');
  return { active, paid, donation, dispute: '/api/disputes/' + dispute.id };
}

function snapshot({ sqlite }: DatabaseBundle) {
  return ['orders', 'order_items', 'inventory_reservations', 'ledger_entries', 'dispute_cases',
    'dispute_holds', 'donation_requests', 'listing_photos', 'cash_collection_events'].map(table => {
    const rows = sqlite.prepare('SELECT * FROM ' + table + ' ORDER BY id').all();
    expect(rows.length, table).toBeGreaterThan(0);
    return rows;
  });
}

async function checkAccess(app: App, ids: Awaited<ReturnType<typeof populate>>, buyer: string, outsider: string) {
  const get = (url: string, Cookie = buyer) => app.request(url, { headers: { Cookie } });
  expect((await get(ids.dispute)).status).toBe(200);
  expect((await get(ids.dispute, outsider)).status).toBe(403);
  expect((await get(ids.donation, outsider)).status).toBe(404);
  const { item } = await (await get(ids.donation)).json() as { item: { photos: { thumbUrl: string }[] } };
  const url = item.photos[0]!.thumbUrl;
  expect((await get(url, outsider)).status).toBe(404);
  const photo = await get(url);
  expect(photo.status).toBe(200);
  const inbox = await (await get('/api/notifications')).json() as { unreadCount: number; items: { id: string }[] };
  expect(inbox.unreadCount).toBeGreaterThan(0);
  return { photo: Buffer.from(await photo.arrayBuffer()), unread: inbox.unreadCount,
    messages: inbox.items.map(row => row.id).sort() };
}

it('restores active reservations, dispute holds, private photos and the unread inbox together', async ({ onTestFinished }) => {
  const handles: IsolatedHandle[] = [];
  const { bundle, app } = createIsolatedNotificationApp(handles);
  const root = handles[0]!.tmpDir;
  onTestFinished(() => {
    for (const handle of handles) if (handle.bundle.sqlite.open) handle.bundle.sqlite.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const admin = await verifyTestUser(app, '+970599000001', 'مشرف');
  bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
  const { cookie: seller } = await verifyTestUser(app, '+970599000002', 'بائع');
  const { cookie: buyer } = await verifyTestUser(app, '+970599000003', 'مشتري');
  const { cookie: outsider } = await verifyTestUser(app, '+970599000004', 'زائر');
  const ids = await populate(app, admin.cookie, seller, buyer);
  const access = await checkAccess(app, ids, buyer, outsider);
  const records = snapshot(bundle);
  const backup = path.join(root, 'backup');
  fs.mkdirSync(backup);
  await bundle.sqlite.backup(path.join(backup, 'jenin.db'));
  fs.cpSync(path.join(root, 'uploads'), path.join(backup, 'uploads'), { recursive: true });
  bundle.sqlite.close();

  const tmpDir = path.join(root, 'restored');
  fs.cpSync(backup, tmpDir, { recursive: true });
  const restored = openDatabase(path.join(tmpDir, 'jenin.db'));
  handles.push({ tmpDir, bundle: restored });
  expect(restored.sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(restored.sqlite.pragma('foreign_key_check')).toEqual([]);
  expect(snapshot(restored)).toEqual(records);
  expect(restored.sqlite.prepare("SELECT qty FROM inventory_reservations WHERE order_id=? AND status='active'")
    .get(ids.active)).toEqual({ qty: 1 });
  expect(restored.sqlite.prepare("SELECT amount_agorot FROM dispute_holds WHERE order_id=? AND status='active'")
    .get(ids.paid)).toEqual({ amount_agorot: 11400 });
  const recovered = createApp({
    ...restored, now: () => new Date('2026-12-10T10:00:00.000Z'),
    imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
    otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
  });
  expect(await checkAccess(recovered, ids, buyer, outsider)).toEqual(access);
});
