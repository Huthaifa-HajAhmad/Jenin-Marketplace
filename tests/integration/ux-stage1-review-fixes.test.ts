import { eq } from 'drizzle-orm';
import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import {
  cartItems,
  checkoutSessions,
  consolidationGroups,
  inspectionRequests,
  inventoryReservations,
  listingPhotos,
  listingVariants,
  listings,
  notificationEvents,
  offers,
  orders,
  users,
} from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { checkCollectionReminders } from '../../src/server/services/collection-reminders';
import { issueInvite } from '../../src/server/services/invitations';

function setup(staffWhatsapp?: string) {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  let nowMs = Date.parse('2026-12-20T10:00:00.000Z');
  const now = () => new Date(nowMs);
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly: true, pilotPayments: 'cash_only', staffWhatsapp },
  });
  const mkUser = (
    id: string,
    phone: string,
    opts?: { role?: 'user' | 'admin'; phoneVerified?: boolean; googleSub?: string; invited?: boolean },
  ) => {
    const createdAt = now().toISOString();
    const role = opts?.role ?? 'user';
    const phoneVerified = opts?.phoneVerified ?? true;
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified, isAdultConfirmed: true, createdAt,
    }).run();
    if (opts?.googleSub) {
      db.sqlite.prepare('INSERT INTO google_accounts (subject, user_id) VALUES (?, ?)').run(opts.googleSub, id);
    }
    if (opts?.invited !== false) {
      ensureInvited(db.sqlite, id, '', createdAt);
    }
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };
  const mkListing = (id: string, sellerId: string, opts?: { stock?: number; negotiable?: boolean; fulfillment?: string[] }) => {
    const createdAt = now().toISOString();
    db.db.insert(listings).values({
      id, sellerId, sellerChannel: 'personal', listingType: 'sale', serviceMode: 'self',
      category: 'jackets', titleAr: `قطعة ${id}`, descriptionAr: 'وصف طويل للقطعة',
      colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
      noKnownDefects: true, priceAgorot: 10000, feeRateBps: 500, expectedFeeAgorot: 500,
      expectedProceedsAgorot: 9500, isNegotiable: opts?.negotiable ?? false, area: 'جنين',
      fulfillmentOptionsJson: JSON.stringify(opts?.fulfillment ?? ['shop_pickup']), moderationStatus: 'active',
      normalizedText: id, expiresAt: '2027-01-20T10:00:00.000Z', createdAt, updatedAt: createdAt,
    }).run();
    db.db.insert(listingVariants).values({
      id: `var_${id}`, listingId: id, sizeLabel: 'M', colorAr: 'أسود', physicalStock: opts?.stock ?? 1, createdAt,
    }).run();
    db.db.insert(listingPhotos).values({
      id: `ph_${id}`, uploaderId: sellerId, listingId: id, displayKey: `${id}.webp`, thumbKey: `${id}-t.webp`,
      width: 800, height: 1000, sortOrder: 0, createdAt,
    }).run();
  };
  const postJson = (url: string, cookie: string, body?: unknown, extraHeaders?: Record<string, string>) =>
    app.request(url, {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie, ...extraHeaders },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { app, db, advanceMinutes: (m: number) => { nowMs += m * 60_000; }, mkUser, mkListing, now, postJson };
}

it('H1: rejects verified invited member requesting or verifying OTP for an unrelated uninvited phone', async () => {
  const { app, db, mkUser, postJson } = setup();
  const verifiedCookie = mkUser('usr_ver', '+970599111001', { phoneVerified: true });
  const reqRes = await postJson('/api/auth/request-otp', verifiedCookie, { phone: '+970599888777' });
  expect(reqRes.status).toBe(403);

  const verRes = await postJson('/api/auth/verify-otp', verifiedCookie, { phone: '+970599888777', code: '123456' });
  expect(verRes.status).toBe(403);

  // Google-linked unverified invited user CAN still bypass stale X-Invitation header
  const googleCookie = mkUser('usr_g', '+970599222002', { phoneVerified: false, googleSub: 'sub_g1' });
  const { id, token } = issueInvite(db.sqlite);
  db.sqlite.prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', id);
  const okRes = await postJson('/api/auth/request-otp', googleCookie, { phone: '+970599222002' }, { 'x-invitation': token });
  expect(okRes.status).toBe(200);
  void app;
});

it('H2: removing an ordinary cart item cancels a mixed checkout and restores the inspection hold', async () => {
  const { app, db, mkUser, mkListing, postJson } = setup();
  const adminCookie = mkUser('adm', '+970599000001', { role: 'admin' });
  const sellerCookie = mkUser('sel', '+970599000002');
  const buyerCookie = mkUser('buy', '+970599000003');
  mkListing('lst_insp', 'sel');
  mkListing('lst_ord', 'sel');

  const reqInsp = await postJson('/api/listings/lst_insp/inspections/request', buyerCookie, { variantId: 'var_lst_insp' });
  const { inspection } = await reqInsp.json() as { inspection: { id: string } };
  await postJson(`/api/seller/inspections/${inspection.id}/confirm`, sellerCookie);
  await postJson(`/api/admin/inspections/${inspection.id}/report`, adminCookie, { finding: 'match', reportNotes: 'سليم' });

  const addOrd = await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_ord', variantId: 'var_lst_ord', quantity: 1 });
  const { cartItemId: ordCartItemId } = await addOrd.json() as { cartItemId: string };

  const startRes = await postJson('/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [
      { listingId: 'lst_ord', variantId: 'var_lst_ord', quantity: 1 },
      { listingId: 'lst_insp', variantId: 'var_lst_insp', quantity: 1 },
    ],
  });
  expect(startRes.status).toBe(201);
  expect(db.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, inspection.id)).get()?.status).toBe('proceeded');

  const delRes = await app.request(`/api/cart/items/${ordCartItemId}`, {
    method: 'DELETE',
    headers: { origin: 'http://localhost', cookie: buyerCookie },
  });
  expect(delRes.status).toBe(200);
  const delBody = await delRes.json() as { restoredInspectionIds?: string[] };
  expect(delBody.restoredInspectionIds).toEqual([inspection.id]);
  expect(db.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, inspection.id)).get()?.status).toBe('report_ready');
  const holds = db.db.select().from(inventoryReservations).where(eq(inventoryReservations.inspectionId, inspection.id)).all();
  expect(holds.some((h) => h.kind === 'inspection_hold' && h.status === 'active')).toBe(true);
});

it('H3 & M3: honors an accepted offer locked by an active checkout hold across expiry, and exposes consumedAt', async () => {
  const { app, db, mkUser, mkListing, now, advanceMinutes, postJson } = setup();
  const sellerCookie = mkUser('sel', '+970599000010');
  const buyerCookie = mkUser('buy', '+970599000011');
  mkListing('lst_off', 'sel', { negotiable: true });

  const soonIso = new Date(now().getTime() + 2 * 60_000).toISOString();
  db.db.insert(offers).values({
    id: 'off_lock', listingId: 'lst_off', variantId: 'var_lst_off', buyerId: 'buy', sellerId: 'sel',
    offeredPriceAgorot: 7000, counterPriceAgorot: null, agreedPriceAgorot: 7000, turn: 'buyer',
    status: 'accepted', maxQuantity: 1, expiresAt: soonIso, acceptedCheckoutExpiresAt: soonIso,
    createdAt: now().toISOString(), updatedAt: now().toISOString(),
  }).run();

  await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_off', variantId: 'var_lst_off', quantity: 1, offerId: 'off_lock' });
  const startRes = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup' });
  expect(startRes.status).toBe(201);
  const { checkoutSessionId } = await startRes.json() as { checkoutSessionId: string };

  // Advance past accepted_checkout_expires_at while the 10-min checkout hold is still active.
  advanceMinutes(5);
  await app.request('/api/offers/mine', { headers: { cookie: sellerCookie } });
  expect(db.db.select().from(offers).where(eq(offers.id, 'off_lock')).get()?.status).toBe('accepted');

  const submitRes = await postJson(`/api/checkout/${checkoutSessionId}/submit`, buyerCookie);
  expect(submitRes.status).toBe(201);
  const submitted = await submitRes.json() as { orders: Array<{ id: string; subtotalAgorot: number }> };
  expect(submitted.orders[0]?.subtotalAgorot).toBe(7000);

  const buyerOffers = await (await app.request('/api/offers/mine', { headers: { cookie: buyerCookie } })).json() as {
    items: Array<{ id: string; consumedAt?: string | null }>;
  };
  expect(buyerOffers.items[0]?.consumedAt).toBeTruthy();

  // Cancelling the eligible buyer order restores consumedAt back to null
  await postJson(`/api/orders/${submitted.orders[0]!.id}/cancel`, buyerCookie);
  const restored = await (await app.request('/api/offers/mine', { headers: { cookie: buyerCookie } })).json() as {
    items: Array<{ id: string; consumedAt?: string | null }>;
  };
  expect(restored.items[0]?.consumedAt).toBeNull();
});

it('M1: GET /api/cart preserves offerId and returns specific offerNoticeAr without wiping on read', async () => {
  const { app, db, mkUser, mkListing, now } = setup();
  const buyerCookie = mkUser('buy', '+970599000020');
  mkUser('sel', '+970599000021');
  mkListing('lst_exp', 'sel', { negotiable: true });
  mkListing('lst_qty', 'sel', { negotiable: true, stock: 3 });

  const past = new Date(now().getTime() - 60_000).toISOString();
  const future = new Date(now().getTime() + 60 * 60_000).toISOString();
  db.db.insert(offers).values([
    {
      id: 'off_e', listingId: 'lst_exp', variantId: 'var_lst_exp', buyerId: 'buy', sellerId: 'sel',
      offeredPriceAgorot: 7000, counterPriceAgorot: null, agreedPriceAgorot: 7000, turn: 'buyer',
      status: 'accepted', maxQuantity: 1, expiresAt: future, acceptedCheckoutExpiresAt: past,
      createdAt: now().toISOString(), updatedAt: now().toISOString(),
    },
    {
      id: 'off_q', listingId: 'lst_qty', variantId: 'var_lst_qty', buyerId: 'buy', sellerId: 'sel',
      offeredPriceAgorot: 8000, counterPriceAgorot: null, agreedPriceAgorot: 8000, turn: 'buyer',
      status: 'accepted', maxQuantity: 1, expiresAt: future, acceptedCheckoutExpiresAt: future,
      createdAt: now().toISOString(), updatedAt: now().toISOString(),
    },
  ]).run();
  db.db.insert(cartItems).values([
    { id: 'ci_e', userId: 'buy', listingId: 'lst_exp', variantId: 'var_lst_exp', quantity: 1, offerId: 'off_e', createdAt: now().toISOString() },
    { id: 'ci_q', userId: 'buy', listingId: 'lst_qty', variantId: 'var_lst_qty', quantity: 2, offerId: 'off_q', createdAt: now().toISOString() },
  ]).run();

  const first = await (await app.request('/api/cart', { headers: { cookie: buyerCookie } })).json() as {
    groups: Array<{ items: Array<{ cartItemId: string; offerNoticeAr?: string }> }>;
  };
  const second = await (await app.request('/api/cart', { headers: { cookie: buyerCookie } })).json() as {
    groups: Array<{ items: Array<{ cartItemId: string; offerNoticeAr?: string }> }>;
  };
  const firstItems = first.groups.flatMap((g) => g.items);
  const secondItems = second.groups.flatMap((g) => g.items);
  expect(firstItems.find((i) => i.cartItemId === 'ci_e')?.offerNoticeAr).toContain('انتهت مهلة');
  expect(firstItems.find((i) => i.cartItemId === 'ci_q')?.offerNoticeAr).toContain('كمية');
  expect(secondItems.find((i) => i.cartItemId === 'ci_e')?.offerNoticeAr).toContain('انتهت مهلة');
  expect(db.db.select().from(cartItems).where(eq(cartItems.id, 'ci_e')).get()?.offerId).toBe('off_e');

  const ordersRes = await (await app.request('/api/orders/buyer', { headers: { cookie: buyerCookie } })).json() as {
    defaultParcelDeliveryFeeAgorot?: number;
    buyerFulfillmentRestriction?: unknown;
  };
  expect(ordersRes.defaultParcelDeliveryFeeAgorot).toBeGreaterThan(0);
  expect(ordersRes.buyerFulfillmentRestriction).toBeDefined();
});

it('M4: order notifications and collection reminders route to /orders with orderId', async () => {
  const { db, mkUser, mkListing, now, postJson, advanceMinutes } = setup();
  mkUser('sel', '+970599000030');
  const buyerCookie = mkUser('buy', '+970599000031');
  mkListing('lst_n', 'sel');

  await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_n', variantId: 'var_lst_n', quantity: 1 });
  const startRes = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup' });
  const { checkoutSessionId } = await startRes.json() as { checkoutSessionId: string };
  const submitRes = await postJson(`/api/checkout/${checkoutSessionId}/submit`, buyerCookie);
  const { orders: created, checkoutGroupId } = await submitRes.json() as {
    checkoutGroupId: string;
    orders: Array<{ id: string }>;
  };
  const orderId = created[0]!.id;

  const buyerNotifs = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'buy')).all();
  expect(buyerNotifs.some((n) => n.actionPath === `/orders?orderId=${orderId}`)).toBe(true);
  expect(buyerNotifs.some((n) => n.actionPath === '/cart')).toBe(false);

  const collectedAt = now().toISOString();
  db.db.update(orders).set({ status: 'ready_for_handover', custodyStatus: 'at_hub', arrivedAtHubAt: collectedAt })
    .where(eq(orders.id, orderId)).run();
  db.db.update(consolidationGroups).set({
    status: 'ready_for_collection',
    collectionStartedAt: collectedAt,
    collectionExpiresAt: new Date(now().getTime() + 10 * 86_400_000).toISOString(),
  }).where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId)).run();

  advanceMinutes(3 * 24 * 60 + 5);
  const rem = checkCollectionReminders({ db: db.db, sqlite: db.sqlite, now }, checkoutGroupId);
  expect(rem.ok).toBe(true);
  const afterRem = db.db.select().from(notificationEvents).where(eq(notificationEvents.entityId, checkoutGroupId)).all();
  expect(afterRem[0]?.actionPath).toBe(`/orders?groupId=${checkoutGroupId}`);
});

it('M5 & M6: cancel returns 409 on submitted and distinct states; nav-counts counts 1 delayed group', async () => {
  const { app, db, mkUser, mkListing, now, postJson, advanceMinutes } = setup();
  mkUser('s1', '+970599000040');
  mkUser('s2', '+970599000041');
  const buyerCookie = mkUser('buy', '+970599000042');
  const otherCookie = mkUser('oth', '+970599000043');
  mkListing('l1', 's1', { fulfillment: ['shop_pickup', 'courier_delivery'] });
  mkListing('l2', 's2', { fulfillment: ['shop_pickup', 'courier_delivery'] });

  await postJson('/api/cart/items', buyerCookie, { listingId: 'l1', variantId: 'var_l1', quantity: 1 });
  const startCancel = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'direct_courier' });
  const { checkoutSessionId: cancelId } = await startCancel.json() as { checkoutSessionId: string };
  expect((await postJson(`/api/checkout/${cancelId}/cancel`, otherCookie)).status).toBe(403);
  const c1 = await postJson(`/api/checkout/${cancelId}/cancel`, buyerCookie);
  expect((await c1.json() as { status: string }).status).toBe('cancelled');
  const c2 = await postJson(`/api/checkout/${cancelId}/cancel`, buyerCookie);
  expect((await c2.json() as { status: string }).status).toBe('already_cancelled');

  // Expired hold cancel returns expired
  await postJson('/api/cart/items', buyerCookie, { listingId: 'l1', variantId: 'var_l1', quantity: 1 });
  const startExp = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'direct_courier' });
  const { checkoutSessionId: expId } = await startExp.json() as { checkoutSessionId: string };
  advanceMinutes(15);
  const ce = await postJson(`/api/checkout/${expId}/cancel`, buyerCookie);
  expect((await ce.json() as { status: string }).status).toBe('expired');

  // Submitted hold cancel returns 409
  await postJson('/api/cart/items', buyerCookie, { listingId: 'l1', variantId: 'var_l1', quantity: 1 });
  await postJson('/api/cart/items', buyerCookie, { listingId: 'l2', variantId: 'var_l2', quantity: 1 });
  const startSub = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'hub_delivery' });
  const { checkoutSessionId: subId } = await startSub.json() as { checkoutSessionId: string };
  const sub = await postJson(`/api/checkout/${subId}/submit`, buyerCookie, {
    delivery: { town: 'جنين', landmark: 'قرب الدوار', phone: '0591234567' },
  });
  expect(sub.status).toBe(201);
  const { checkoutGroupId } = await sub.json() as { checkoutGroupId: string };
  expect((await postJson(`/api/checkout/${subId}/cancel`, buyerCookie)).status).toBe(409);
  expect(db.db.select().from(checkoutSessions).where(eq(checkoutSessions.id, subId)).get()?.status).toBe('submitted');

  // M6: 2 orders in 1 delayed_buyer_choice group count as 1 buyerActionable
  db.db.update(consolidationGroups).set({ status: 'delayed_buyer_choice', updatedAt: now().toISOString() })
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId)).run();
  const counts = await (await app.request('/api/nav-counts', { headers: { cookie: buyerCookie } })).json() as { buyerActionable?: number };
  expect(counts.buyerActionable).toBe(1);
});

it('blocks silent checkout price increases when offer expires and requires expectedItemsAgorot confirmation', async () => {
  const { app, db, mkUser, mkListing, now, postJson } = setup();
  mkUser('sel', '+970599000050');
  const buyerCookie = mkUser('buy', '+970599000051');
  mkListing('lst_p', 'sel', { negotiable: true });
  const past = new Date(now().getTime() - 60_000).toISOString();
  const future = new Date(now().getTime() + 60 * 60_000).toISOString();
  db.db.insert(offers).values({
    id: 'off_p', listingId: 'lst_p', variantId: 'var_lst_p', buyerId: 'buy', sellerId: 'sel',
    offeredPriceAgorot: 7000, counterPriceAgorot: null, agreedPriceAgorot: 7000, turn: 'buyer',
    status: 'accepted', maxQuantity: 1, expiresAt: future, acceptedCheckoutExpiresAt: past,
    createdAt: now().toISOString(), updatedAt: now().toISOString(),
  }).run();
  db.db.insert(cartItems).values({
    id: 'ci_p', userId: 'buy', listingId: 'lst_p', variantId: 'var_lst_p', quantity: 1, offerId: 'off_p', createdAt: now().toISOString(),
  }).run();

  // Omitted expectedItemsAgorot must reject without creating hold or clearing offer
  const omitted = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup' });
  expect([409, 410]).toContain(omitted.status);
  expect(db.db.select().from(checkoutSessions).all()).toHaveLength(0);
  expect(db.db.select().from(cartItems).where(eq(cartItems.id, 'ci_p')).get()?.offerId).toBe('off_p');

  // Stale expectedItemsAgorot (7000) must reject with 409 CART_PRICE_CHANGED
  const stale = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup', expectedItemsAgorot: 7000 });
  expect(stale.status).toBe(409);
  expect(((await stale.json()) as { code?: string }).code).toBe('CART_PRICE_CHANGED');
  expect(db.db.select().from(checkoutSessions).all()).toHaveLength(0);
  expect(db.db.select().from(cartItems).where(eq(cartItems.id, 'ci_p')).get()?.offerId).toBe('off_p');

  // Confirmed expectedItemsAgorot (10000) succeeds, clears stale offer_id, and holds at regular price
  const confirmed = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup', expectedItemsAgorot: 10000 });
  expect(confirmed.status).toBe(201);
  expect(db.db.select().from(cartItems).where(eq(cartItems.id, 'ci_p')).get()?.offerId).toBeNull();
  expect(app).toBeDefined();
});

it('shows the locked held offer price on GET /api/cart after the offer deadline passes', async () => {
  const { app, db, mkUser, mkListing, now, advanceMinutes, postJson } = setup();
  mkUser('sel', '+970599000060');
  const buyerCookie = mkUser('buy', '+970599000061');
  mkListing('lst_hold', 'sel', { negotiable: true });
  const soonIso = new Date(now().getTime() + 2 * 60_000).toISOString();
  db.db.insert(offers).values({
    id: 'off_hold', listingId: 'lst_hold', variantId: 'var_lst_hold', buyerId: 'buy', sellerId: 'sel',
    offeredPriceAgorot: 7000, counterPriceAgorot: null, agreedPriceAgorot: 7000, turn: 'buyer',
    status: 'accepted', maxQuantity: 1, expiresAt: soonIso, acceptedCheckoutExpiresAt: soonIso,
    createdAt: now().toISOString(), updatedAt: now().toISOString(),
  }).run();
  await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_hold', variantId: 'var_lst_hold', quantity: 1, offerId: 'off_hold' });
  const startRes = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup', expectedItemsAgorot: 7000 });
  expect(startRes.status).toBe(201);

  advanceMinutes(5);
  const cart = await (await app.request('/api/cart', { headers: { cookie: buyerCookie } })).json() as {
    groups: Array<{ items: Array<{ unitPriceAgorot: number; offerId: string | null; offerExpired?: boolean; offerNoticeAr?: string }> }>;
  };
  expect(cart.groups[0]?.items[0]).toMatchObject({ unitPriceAgorot: 7000, offerId: 'off_hold' });
  expect(cart.groups[0]?.items[0]?.offerExpired).toBeFalsy();
  expect(cart.groups[0]?.items[0]?.offerNoticeAr).toBeUndefined();
});

it('returns heldSession from checkout snapshot and cancels stale hold when addToCart replaces quantity', async () => {
  const { app, db, mkUser, mkListing, postJson } = setup();
  mkUser('sel', '+970599000070');
  const buyerCookie = mkUser('buy', '+970599000071');
  mkListing('lst_qty2', 'sel', { stock: 3 });

  await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_qty2', variantId: 'var_lst_qty2', quantity: 2 });
  const startRes = await postJson('/api/checkout/start', buyerCookie, { fulfillmentMethod: 'shop_pickup', expectedItemsAgorot: 20000 });
  expect(startRes.status).toBe(201);
  const { checkoutSessionId } = await startRes.json() as { checkoutSessionId: string };

  // Snapshot returns 2 units on heldSession even when explicit query asks for that session
  const snapRes = await (await app.request(`/api/cart?session=${checkoutSessionId}`, { headers: { cookie: buyerCookie } })).json() as {
    heldSession?: { checkoutSessionId: string; groups: Array<{ items: Array<{ quantity: number; unitPriceAgorot: number }> }> } | null;
  };
  expect(snapRes.heldSession?.checkoutSessionId).toBe(checkoutSessionId);
  expect(snapRes.heldSession?.groups[0]?.items[0]).toMatchObject({ quantity: 2, unitPriceAgorot: 10000 });

  // Replacing cart quantity from 2 -> 1 cancels the stale 2-unit hold atomically
  const updRes = await postJson('/api/cart/items', buyerCookie, { listingId: 'lst_qty2', variantId: 'var_lst_qty2', quantity: 1 });
  expect(updRes.status).toBe(201);
  const updBody = await updRes.json() as { cancelledCheckoutSessionIds?: string[] };
  expect(updBody.cancelledCheckoutSessionIds).toEqual([checkoutSessionId]);
  expect(db.db.select().from(checkoutSessions).where(eq(checkoutSessions.id, checkoutSessionId)).get()?.status).toBe('cancelled');
  const holds = db.db.select().from(inventoryReservations).all();
  expect(holds.every((h) => h.status !== 'active')).toBe(true);
});
