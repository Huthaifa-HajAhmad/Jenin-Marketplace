import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { seedDatabase } from '../../src/server/db/seed';
import { createApp } from '../../src/server/http/app';

it('keeps donations out of public search, link previews and image caches', async ({ onTestFinished }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-private-'));
  const bundle = openDatabase(':memory:');
  onTestFinished(() => {
    bundle.sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const imageStorage = new LocalDiskImageStorage(dir);
  await seedDatabase({ ...bundle, imageStorage });
  const app = createApp({
    ...bundle, imageStorage, otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
  });
  const id = 'lst_seed_abaya_donation';
  for (const query of ['', '?listingType=all', '?listingType=donation']) {
    const response = await app.request('/api/listings' + query);
    expect(await response.text()).not.toContain(id);
  }
  const url = '/api/listings/' + id;
  expect((await app.request(url)).status).toBe(404);
  const preview = await app.request('/items/' + id, { headers: { Accept: 'text/html' } });
  expect(await preview.text()).not.toContain('og:image');

  const phone = '+970599999817';
  const post = (route: string, body: object) => app.request('/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const otp = await post('request-otp', { phone });
  const { devCode } = await otp.json() as { devCode: string };
  const verified = await post('verify-otp', {
    phone, code: devCode, aliasName: 'زائر', area: 'جنين', isAdultConfirmed: true,
  });
  const Cookie = verified.headers.get('set-cookie')!.split(';')[0]!;
  for (const route of ['/api/auth/me', '/api/seller/listings']) {
    const response = await app.request(route, { headers: { Cookie } });
    expect(response.status, route).toBe(200);
    expect(response.headers.get('cache-control'), route).toBe('private, no-store');
  }
  for (const route of ['/api/donations/listings', '/api/notifications', '/api/favorites', '/api/saved-searches']) {
    expect((await app.request(route)).status, route).toBe(403);
    const response = await app.request(route, { headers: { Cookie } });
    expect(response.status, route).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
  }
  expect((await app.request('/api/admin/staff-reports', { headers: { Cookie } })).status).toBe(403);
  const detail = await app.request(url, { headers: { Cookie } });
  const { listing } = await detail.json() as { listing: { photos: { displayUrl: string; thumbUrl: string }[] } };
  expect(detail.headers.get('cache-control')).toContain('no-store');
  const feed = '/api/listings?listingType=donation';
  expect(await (await app.request(feed, { headers: { Cookie } })).text()).toContain(id);
  for (const key of [listing.photos[0]!.displayUrl, listing.photos[0]!.thumbUrl]) {
    expect((await app.request(key)).status).toBe(404);
    const image = await app.request(key, { headers: { Cookie } });
    expect(image.status).toBe(200);
    expect(image.headers.get('cache-control')).toContain('no-store');
  }

  const message = await app.request(url + '/messages', {
    method: 'POST', headers: { Cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'text', bodyAr: 'أرغب في طلب هذه القطعة' }),
  });
  expect(message.status).toBe(404);
  expect(bundle.sqlite.prepare('SELECT id FROM threads').all()).toHaveLength(0);

  const now = new Date().toISOString();
  bundle.sqlite.prepare(`
    INSERT INTO donation_requests (id, listing_id, donor_id, requester_id, status, created_at, updated_at)
    SELECT 'reserved', id, seller_id, 'usr_merchant_yasmeen', 'pending', ?, ? FROM listings WHERE id = ?
  `).run(now, now, id);
  const events = bundle.sqlite.prepare(`
    SELECT recipient_user_id, lock_screen_body_ar, payload_json FROM notification_events
    WHERE category = 'donations' ORDER BY rowid
  `);
  expect(events.all()).toMatchObject([{ recipient_user_id: 'usr_seller_layla' }]);
  const selectRecipient = bundle.sqlite.prepare("UPDATE donation_requests SET status = 'selected' WHERE id = 'reserved'");
  bundle.sqlite.exec('BEGIN');
  selectRecipient.run();
  bundle.sqlite.exec('ROLLBACK');
  expect(events.all()).toHaveLength(1);
  selectRecipient.run();
  expect(events.all()).toMatchObject([
    { recipient_user_id: 'usr_seller_layla', payload_json: '{}' },
    { recipient_user_id: 'usr_merchant_yasmeen', payload_json: '{}' },
  ]);
  for (const event of events.all() as { lock_screen_body_ar: string }[]) {
    expect(event.lock_screen_body_ar).toBe('لديك تحديث خاص في سوق جنين');
  }
  expect(await (await app.request(feed, { headers: { Cookie } })).text()).not.toContain(id);
  expect((await app.request(url, { headers: { Cookie } })).status).toBe(404);
  expect((await app.request(listing.photos[0]!.displayUrl, { headers: { Cookie } })).status).toBe(404);
});
