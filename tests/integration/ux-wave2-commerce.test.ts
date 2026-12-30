import { eq } from 'drizzle-orm';
import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import {
  cartItems,
  inspectionRequests,
  inventoryReservations,
  listingPhotos,
  listingVariants,
  listings,
  offers,
  users,
} from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { issueInvite } from '../../src/server/services/invitations';

function setup() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  let nowMs = Date.parse('2026-12-20T10:00:00.000Z');
  const now = () => new Date(nowMs);
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly: true, pilotPayments: 'cash_only' },
  });
  const mkUser = (id: string, phone: string, role: 'user' | 'admin' = 'user', phoneVerified = true) => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified, isAdultConfirmed: true, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };
  const mkListing = (id: string, sellerId: string, fulfillmentOptions: string[], negotiable = false) => {
    const createdAt = now().toISOString();
    db.db.insert(listings).values({
      id, sellerId, sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self',
      category: 'jackets', titleAr: `قطعة ${id}`, descriptionAr: 'وصف طويل للقطعة',
      colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
      noKnownDefects: true, priceAgorot: 10000, feeRateBps: 500, expectedFeeAgorot: 500,
      expectedProceedsAgorot: 9500, isNegotiable: negotiable, area: 'جنين',
      fulfillmentOptionsJson: JSON.stringify(fulfillmentOptions), moderationStatus: 'active',
      normalizedText: id, expiresAt: '2027-01-20T10:00:00.000Z', createdAt, updatedAt: createdAt,
    }).run();
    db.db.insert(listingVariants).values({
      id: `var_${id}`, listingId: id, sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, createdAt,
    }).run();
    db.db.insert(listingPhotos).values({
      id: `ph_${id}`, uploaderId: sellerId, listingId: id, displayKey: `${id}.webp`, thumbKey: `${id}-t.webp`,
      width: 800, height: 1000, sortOrder: 0, createdAt,
    }).run();
  };
  return { app, db, advanceMinutes: (m: number) => { nowMs += m * 60_000; }, mkUser, mkListing, now };
}

it('allows an already-invited signed-in user to verify phone even with a stale expired X-Invitation header', async () => {
  const { app, db, mkUser } = setup();
  const cookie = mkUser('usr_g', '+970599111222', 'user', false);
  db.sqlite.prepare('INSERT INTO google_accounts (subject, user_id) VALUES (?, ?)').run('sub_g_test', 'usr_g');
  const { id, token } = issueInvite(db.sqlite);
  db.sqlite.prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', id);

  const res = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie, 'x-invitation': token },
    body: JSON.stringify({ phone: '+970599111222' }),
  });
  expect(res.status).toBe(200);
});

it('validates inspection fulfillment before consuming the hold and exposes fulfillmentOptions', async () => {
  const { app, db, mkUser, mkListing } = setup();
  const adminCookie = mkUser('adm', '+970599000001', 'admin');
  const sellerCookie = mkUser('sel', '+970599000002');
  const buyerCookie = mkUser('buy', '+970599000003');
  mkListing('lst_del', 'sel', ['courier_delivery']);

  const reqRes = await app.request('/api/listings/lst_del/inspections/request', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ variantId: 'var_lst_del' }),
  });
  const { inspection } = await reqRes.json() as { inspection: { id: string } };
  await app.request(`/api/seller/inspections/${inspection.id}/confirm`, {
    method: 'POST', headers: { origin: 'http://localhost', cookie: sellerCookie },
  });
  await app.request(`/api/admin/inspections/${inspection.id}/report`, {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ finding: 'match', reportNotes: 'مطابقة للوصف' }),
  });

  // Buyer nav count includes the report_ready inspection
  const counts = await (await app.request('/api/nav-counts', { headers: { cookie: buyerCookie } })).json() as { buyerActionable?: number };
  expect(counts.buyerActionable).toBe(1);

  const list = await (await app.request('/api/inspections/mine', { headers: { cookie: buyerCookie } })).json() as {
    items: Array<{ id: string; fulfillmentOptions?: string[] }>;
  };
  expect(list.items[0]?.fulfillmentOptions).toEqual(['courier_delivery']);

  // Incompatible method must fail with 400 and leave inspection report_ready with hold active
  const bad = await app.request(`/api/inspections/${inspection.id}/decide`, {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ action: 'proceed_to_checkout', fulfillmentMethod: 'shop_pickup' }),
  });
  expect(bad.status).toBe(400);
  expect(db.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, inspection.id)).get()?.status).toBe('report_ready');

  // Valid courier method succeeds, and cancelling the hold restores report_ready + inspection_hold
  const ok = await app.request(`/api/inspections/${inspection.id}/decide`, {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ action: 'proceed_to_checkout', fulfillmentMethod: 'direct_courier' }),
  });
  expect(ok.status).toBe(200);
  const { checkoutSessionId } = await ok.json() as { checkoutSessionId: string };

  const cancel = await app.request(`/api/checkout/${checkoutSessionId}/cancel`, {
    method: 'POST', headers: { origin: 'http://localhost', cookie: buyerCookie },
  });
  expect(cancel.status).toBe(200);
  expect(db.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, inspection.id)).get()?.status).toBe('report_ready');
  const holds = db.db.select().from(inventoryReservations).where(eq(inventoryReservations.inspectionId, inspection.id)).all();
  expect(holds.some((h) => h.kind === 'inspection_hold' && h.status === 'active')).toBe(true);

  // Can proceed again and submit checkout cleanly
  const okAgain = await app.request(`/api/inspections/${inspection.id}/decide`, {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ action: 'proceed_to_checkout', fulfillmentMethod: 'direct_courier' }),
  });
  expect(okAgain.status).toBe(200);
  const secondSession = ((await okAgain.json()) as { checkoutSessionId: string }).checkoutSessionId;
  const sub = await app.request(`/api/checkout/${secondSession}/submit`, {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ delivery: { town: 'جنين', landmark: 'قرب المسجد', phone: '' } }),
  });
  expect(sub.status).toBe(201);
});

it('expires stale accepted offers, clears expired cart offer refs, and lets buyer cancel a checkout hold', async () => {
  const { app, db, advanceMinutes, mkUser, mkListing } = setup();
  mkUser('sel', '+970599000002');
  const buyerCookie = mkUser('buy', '+970599000003');
  mkListing('lst_neg', 'sel', ['shop_pickup', 'courier_delivery'], true);

  const created = await app.request('/api/listings/lst_neg/offers', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ variantId: 'var_lst_neg', offeredPriceAgorot: 8000 }),
  });
  const offerId = ((await created.json()) as { offer: { id: string } }).offer.id;
  // Seller accepts manually in DB to simulate accepted offer with 12h expiry
  const nowIso = new Date('2026-12-20T10:00:00.000Z').toISOString();
  const expIso = new Date('2026-12-20T22:00:00.000Z').toISOString();
  db.db.update(offers).set({
    status: 'accepted', agreedPriceAgorot: 8000, acceptedCheckoutExpiresAt: expIso, updatedAt: nowIso,
  }).where(eq(offers.id, offerId)).run();

  const added = await app.request('/api/cart/items', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ listingId: 'lst_neg', variantId: 'var_lst_neg', quantity: 1, offerId }),
  });
  expect(added.status).toBe(201);

  advanceMinutes(13 * 60);
  const offersRes = await (await app.request('/api/offers/mine', { headers: { cookie: buyerCookie } })).json() as {
    items: Array<{ id: string; status: string }>;
  };
  expect(offersRes.items[0]?.status).toBe('expired');

  const cartRes = await (await app.request('/api/cart', { headers: { cookie: buyerCookie } })).json() as {
    groups: Array<{ items: Array<{ offerId: string | null; offerExpired?: boolean; unitPriceAgorot: number }> }>;
  };
  expect(cartRes.groups[0]?.items[0]).toMatchObject({ offerId: null, offerExpired: true, unitPriceAgorot: 10000 });
  // GET /api/cart stays pure until implicit-cart checkout clears the stale reference atomically
  expect(db.db.select().from(cartItems).all()[0]?.offerId).toBe(offerId);

  // Start shop_pickup hold, cancel it, then start hub_delivery without 409
  const s1 = await app.request('/api/checkout/start', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ fulfillmentMethod: 'shop_pickup', expectedItemsAgorot: 10000 }),
  });
  expect(s1.status).toBe(201);
  expect(db.db.select().from(cartItems).all()[0]?.offerId).toBeNull();
  const sessionId = ((await s1.json()) as { checkoutSessionId: string }).checkoutSessionId;

  const cancelled = await app.request(`/api/checkout/${sessionId}/cancel`, {
    method: 'POST', headers: { origin: 'http://localhost', cookie: buyerCookie },
  });
  expect(cancelled.status).toBe(200);

  const s2 = await app.request('/api/checkout/start', {
    method: 'POST',
    headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: buyerCookie },
    body: JSON.stringify({ fulfillmentMethod: 'direct_courier' }),
  });
  expect(s2.status).toBe(201);
});
