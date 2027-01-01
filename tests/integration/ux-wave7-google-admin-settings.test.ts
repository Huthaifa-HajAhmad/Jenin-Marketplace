import { expect, it, onTestFinished, vi } from 'vitest';
import { SimulatedCashCollectionAdapter } from '../../src/server/adapters/cash-collection';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { runMigrations } from '../../src/server/db/migrations';
import { listingPhotos, listingVariants, listings, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { processPartialOrderRefund } from '../../src/server/services/refund-execution';

const verify = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verify; } }));

function cookiePair(res: Response, name: string): string {
  const raw = res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
  if (!raw) throw new Error(`Missing cookie ${name}`);
  return raw.split(';')[0]!;
}

function setup() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = () => new Date('2026-12-30T18:00:00.000Z');
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: {
      inviteOnly: true,
      trustProxy: true,
      googleClientId: 'pilot.apps.googleusercontent.com',
    },
  });

  const makeUser = (id: string, role: 'user' | 'staff' | 'admin', phone: string) => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified: true, isAdultConfirmed: true, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };

  const makeListing = (id: string, sellerId: string) => {
    const createdAt = now().toISOString();
    db.db.insert(listings).values({
      id,
      sellerId,
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'jackets',
      titleAr: 'سترة صوف',
      descriptionAr: 'وصف واضح للقطعة',
      colorAr: 'أسود',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      priceAgorot: 8000,
      feeRateBps: 500,
      expectedFeeAgorot: 400,
      expectedProceedsAgorot: 7600,
      isNegotiable: false,
      isInspected: false,
      area: 'جنين',
      fulfillmentOptionsJson: JSON.stringify(['shop_pickup', 'courier_delivery']),
      moderationStatus: 'active',
      normalizedText: id,
      expiresAt: '2027-02-01T00:00:00.000Z',
      createdAt,
      updatedAt: createdAt,
    }).run();
    db.db.insert(listingVariants).values({
      id: `var_${id}`,
      listingId: id,
      sizeLabel: 'M',
      colorAr: 'أسود',
      physicalStock: 3,
      isInspected: false,
      createdAt,
    }).run();
    db.db.insert(listingPhotos).values({
      id: `ph_${id}`,
      uploaderId: sellerId,
      listingId: id,
      displayKey: `${id}.webp`,
      thumbKey: `${id}-t.webp`,
      width: 800,
      height: 1000,
      sortOrder: 0,
      createdAt,
    }).run();
  };

  const req = (method: string, url: string, opts?: { cookie?: string; body?: unknown; host?: string }) =>
    app.request(url, {
      method,
      headers: {
        origin: 'http://localhost',
        host: opts?.host ?? 'souqjenin.dpdns.org',
        ...(opts?.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(opts?.cookie ? { cookie: opts.cookie } : {}),
      },
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  return { app, db, makeUser, makeListing, req };
}

it('toggles inviteOnly live via app_settings, allows phone-free Google signup, and preserves access when re-enabled', async () => {
  const { db, makeUser, req } = setup();
  // Migration 025 is idempotent
  expect(runMigrations(db.sqlite)).toEqual([]);

  const memberCookie = makeUser('usr_m', 'user', '+970599100001');
  const staffCookie = makeUser('usr_s', 'staff', '+970599100002');
  const adminCookie = makeUser('usr_a', 'admin', '+970599100003');

  // Authorization and validation on PUT /api/admin/invitations/mode
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: memberCookie, body: { inviteOnly: false } })).status).toBe(403);
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: staffCookie, body: { inviteOnly: false } })).status).toBe(403);
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: 'no' } })).status).toBe(400);

  // Starts invite-only from config
  expect((await req('GET', '/api/listings')).status).toBe(403);
  const initialMe = await (await req('GET', '/api/auth/me')).json() as { inviteOnly?: boolean };
  expect(initialMe.inviteOnly).toBe(true);

  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'lian-sub', email: 'lian@example.com', email_verified: true, name: 'ليان' }),
  });
  const pendingRes = await req('POST', '/api/auth/google', { body: { credential: 'tok-lian' } });
  expect(pendingRes.status).toBe(200);
  expect(await pendingRes.json()).toMatchObject({ pendingLink: true, pendingMode: 'link' });
  const pendingCookie = cookiePair(pendingRes, 'jenin_google_link');

  // Turn invite-only OFF at runtime without restarting the app
  const openRes = await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: false } });
  expect(openRes.status).toBe(200);
  expect(await openRes.json()).toEqual({ inviteOnly: false });

  expect((await req('GET', '/api/listings')).status).toBe(200);
  expect((await req('POST', '/api/admin/invitations', { cookie: adminCookie, body: {} })).status).toBe(409);

  // Existing pending Google link cookie upgrades to signup when open mode is active
  const upgradedMe = await (await req('GET', '/api/auth/me', { cookie: pendingCookie })).json() as {
    inviteOnly?: boolean;
    pendingGoogle?: { mode: string };
  };
  expect(upgradedMe.inviteOnly).toBeUndefined();
  expect(upgradedMe.pendingGoogle?.mode).toBe('signup');

  // Phone-free Google signup completes without phone
  const completeRes = await req('POST', '/api/auth/google/complete', {
    cookie: pendingCookie,
    body: { aliasName: 'ليان', area: 'جنين', isAdultConfirmed: true },
  });
  expect(completeRes.status).toBe(200);
  const lianSession = cookiePair(completeRes, 'jenin_session');
  expect(await completeRes.json()).toMatchObject({
    user: {
      aliasName: 'ليان',
      area: 'جنين',
      phoneVerified: false,
      googleLinked: true,
      accountVerified: true,
      phoneMasked: 'غير مؤكد',
      isAdultConfirmed: true,
    },
  });

  // Phone OTP signup also works while open
  const otpReq = await req('POST', '/api/auth/request-otp', { body: { phone: '0599222333' } });
  expect(otpReq.status).toBe(200);
  const { devCode } = await otpReq.json() as { devCode: string };
  const otpVerify = await req('POST', '/api/auth/verify-otp', {
    body: { phone: '0599222333', code: devCode, aliasName: 'سامي', area: 'جنين', isAdultConfirmed: true },
  });
  expect(otpVerify.status).toBe(200);
  const phoneSession = cookiePair(otpVerify, 'jenin_session');

  // Re-enable invite-only: guests blocked again, members registered while open keep full access
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: true } })).status).toBe(200);
  expect((await req('GET', '/api/listings')).status).toBe(403);
  expect((await req('GET', '/api/listings', { cookie: lianSession })).status).toBe(200);
  expect((await req('GET', '/api/listings', { cookie: phoneSession })).status).toBe(200);
  expect((await req('POST', '/api/auth/google', { body: { credential: 'tok-lian' } })).status).toBe(200);
});

it('requires a delivery contact phone only when a Google buyer has no phone on file', async () => {
  const { db, makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('usr_a', 'admin', '+970599100003');
  makeUser('usr_sel', 'user', '+970599100009');
  makeListing('lst_1', 'usr_sel');

  await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: false } });
  verify.mockResolvedValue({
    getPayload: () => ({ sub: 'buyer-no-phone', email: 'b@example.com', email_verified: true, name: 'رنا' }),
  });
  const pendingCookie = cookiePair(await req('POST', '/api/auth/google', { body: { credential: 'tok-b' } }), 'jenin_google_link');
  const signup = await req('POST', '/api/auth/google/complete', {
    cookie: pendingCookie,
    body: { aliasName: 'رنا', area: 'جنين', isAdultConfirmed: true },
  });
  expect(signup.status).toBe(200);
  const buyerCookie = cookiePair(signup, 'jenin_session');

  // Pickup without phone succeeds
  const pickupStart = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'shop_pickup', items: [{ listingId: 'lst_1', variantId: 'var_lst_1', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  expect((await req('POST', `/api/checkout/${pickupStart.checkoutSessionId}/submit`, { cookie: buyerCookie })).status).toBe(201);

  // Delivery without phone fails with DELIVERY_PHONE_REQUIRED
  const delStart = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_1', variantId: 'var_lst_1', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const missingPhone = await req('POST', `/api/checkout/${delStart.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'جنين', landmark: 'قرب الدوار الرئيسي' } },
  });
  expect(missingPhone.status).toBe(400);
  expect(await missingPhone.json()).toMatchObject({ code: 'DELIVERY_PHONE_REQUIRED' });

  // Delivery with phone succeeds and shows normalized phone to staff
  const withPhone = await req('POST', `/api/checkout/${delStart.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'جنين', landmark: 'قرب الدوار الرئيسي', phone: '0599123456' } },
  });
  expect(withPhone.status).toBe(201);

  const adminOrders = await (await req('GET', '/api/admin/orders?state=open', { cookie: adminCookie })).json() as {
    items: Array<{ fulfillmentMethod: string; delivery: { phone: string | null } | null }>;
  };
  const deliveryOrder = adminOrders.items.find((r) => r.fulfillmentMethod === 'direct_courier');
  expect(deliveryOrder?.delivery?.phone).toBe('+970599123456');
  expect(db).toBeDefined();
});

it('updates parcel delivery fee live from admin settings without resetting inviteOnly or historical orders', async () => {
  const { db, makeUser, makeListing, req } = setup();
  const memberCookie = makeUser('usr_m', 'user', '+970599100001');
  const staffCookie = makeUser('usr_s', 'staff', '+970599100002');
  const adminCookie = makeUser('usr_a', 'admin', '+970599100003');
  makeUser('usr_sel', 'user', '+970599100009');
  makeListing('lst_fee', 'usr_sel');

  // Historical order placed while fee is default 2000
  const oldStart = await (await req('POST', '/api/checkout/start', {
    cookie: memberCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_fee', variantId: 'var_lst_fee', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const oldSub = await (await req('POST', `/api/checkout/${oldStart.checkoutSessionId}/submit`, {
    cookie: memberCookie,
    body: { delivery: { town: 'جنين', landmark: 'قرب المركز' } },
  })).json() as { orders: Array<{ id: string; quotedDeliveryFeeAgorot: number }> };
  expect(oldSub.orders[0]?.quotedDeliveryFeeAgorot).toBe(2000);

  // Auth & validation guards (while invite-only is active, guests get 403 from invite gate; members & staff get 403 from admin guard)
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { body: { parcelDeliveryFeeAgorot: 1500 } })).status).toBe(403);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { cookie: memberCookie, body: { parcelDeliveryFeeAgorot: 1500 } })).status).toBe(403);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { cookie: staffCookie, body: { parcelDeliveryFeeAgorot: 1500 } })).status).toBe(403);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { cookie: adminCookie, body: { parcelDeliveryFeeAgorot: -100 } })).status).toBe(400);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { cookie: adminCookie, body: { parcelDeliveryFeeAgorot: 1550 } })).status).toBe(400);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { cookie: adminCookie, body: { parcelDeliveryFeeAgorot: 100100 } })).status).toBe(400);

  // Set inviteOnly to false first: guest now hits 401 on admin endpoint, then update delivery fee -> inviteOnly must stay false
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: false } })).status).toBe(200);
  expect((await req('PUT', '/api/admin/settings/delivery-fee', { body: { parcelDeliveryFeeAgorot: 1500 } })).status).toBe(401);
  const feeRes = await req('PUT', '/api/admin/settings/delivery-fee', { cookie: adminCookie, body: { parcelDeliveryFeeAgorot: 1500 } });
  expect(feeRes.status).toBe(200);
  expect(await feeRes.json()).toEqual({ parcelDeliveryFeeAgorot: 1500 });

  // Toggling inviteOnly back must NOT overwrite parcel_delivery_fee_agorot
  expect((await req('PUT', '/api/admin/invitations/mode', { cookie: adminCookie, body: { inviteOnly: true } })).status).toBe(200);

  const statusJson = await (await req('GET', '/api/admin/system-status', { cookie: adminCookie })).json() as {
    operationalConfig: { parcelDeliveryFeeAgorot: number };
  };
  expect(statusJson.operationalConfig.parcelDeliveryFeeAgorot).toBe(1500);

  const cartJson = await (await req('GET', '/api/cart', { cookie: memberCookie })).json() as { defaultParcelDeliveryFeeAgorot: number };
  expect(cartJson.defaultParcelDeliveryFeeAgorot).toBe(1500);

  const buyerOrdersJson = await (await req('GET', '/api/orders/buyer', { cookie: memberCookie })).json() as {
    defaultParcelDeliveryFeeAgorot: number;
    items: Array<{ id: string; quotedDeliveryFeeAgorot: number }>;
  };
  expect(buyerOrdersJson.defaultParcelDeliveryFeeAgorot).toBe(1500);
  expect(buyerOrdersJson.items.find((o) => o.id === oldSub.orders[0]!.id)?.quotedDeliveryFeeAgorot).toBe(2000);

  // New order snapshots updated 1500 fee; donations reflect it too
  const newStart = await (await req('POST', '/api/checkout/start', {
    cookie: memberCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_fee', variantId: 'var_lst_fee', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const newSub = await (await req('POST', `/api/checkout/${newStart.checkoutSessionId}/submit`, {
    cookie: memberCookie,
    body: { delivery: { town: 'جنين', landmark: 'قرب المركز' } },
  })).json() as { orders: Array<{ quotedDeliveryFeeAgorot: number }> };
  expect(newSub.orders[0]?.quotedDeliveryFeeAgorot).toBe(1500);

  const createdAt = new Date('2026-12-30T18:00:00.000Z').toISOString();
  db.db.insert(listings).values({
    id: 'lst_don_fee', sellerId: 'usr_sel', sellerChannel: 'personal', listingType: 'donation', serviceMode: 'self',
    category: 'jackets', titleAr: 'معطف تبرع', descriptionAr: 'جيد', colorAr: 'أزرق', sizeLabel: 'L', sizeType: 'letter',
    condition: 'good', noKnownDefects: true, priceAgorot: 0, feeRateBps: 0, expectedFeeAgorot: 0, expectedProceedsAgorot: 0,
    isNegotiable: false, isInspected: false, area: 'جنين',
    fulfillmentOptionsJson: JSON.stringify(['shop_pickup', 'courier_delivery']), moderationStatus: 'active',
    normalizedText: 'don', expiresAt: '2027-02-01T00:00:00.000Z', createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(listingVariants).values({
    id: 'var_don_fee', listingId: 'lst_don_fee', sizeLabel: 'L', colorAr: 'أزرق', physicalStock: 1, isInspected: false, createdAt,
  }).run();
  const dons = await (await req('GET', '/api/donations/listings', { cookie: memberCookie })).json() as {
    items: Array<{ id: string; quotedDeliveryFeeAgorot: number }>;
  };
  expect(dons.items.find((d) => d.id === 'lst_don_fee')?.quotedDeliveryFeeAgorot).toBe(1500);

  // Promo 0 fee works cleanly
  const zeroRes = await req('PUT', '/api/admin/settings/delivery-fee', { cookie: adminCookie, body: { parcelDeliveryFeeAgorot: 0 } });
  expect(zeroRes.status).toBe(200);
  expect(((await (await req('GET', '/api/cart', { cookie: memberCookie })).json()) as { defaultParcelDeliveryFeeAgorot: number }).defaultParcelDeliveryFeeAgorot).toBe(0);
});

it('locks delivery fee on checkout session and rejects stale checkout or donation delivery quotes', async () => {
  const { db, makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm_q', 'admin', '+970599100021');
  makeUser('sel_q', 'user', '+970599100022');
  const buyerCookie = makeUser('buy_q', 'user', '+970599100023');
  makeListing('lst_q', 'sel_q');

  // Start checkout at ₪20 (2000), raise admin fee to ₪1000 (100000), held cart + submit must keep 2000
  const started = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: {
      fulfillmentMethod: 'direct_courier',
      expectedItemsAgorot: 8000,
      expectedDeliveryFeeAgorot: 2000,
      items: [{ listingId: 'lst_q', variantId: 'var_lst_q', quantity: 1 }],
    },
  });
  expect(started.status).toBe(201);
  const { checkoutSessionId } = await started.json() as { checkoutSessionId: string };

  expect((await req('PUT', '/api/admin/settings/delivery-fee', {
    cookie: adminCookie,
    body: { parcelDeliveryFeeAgorot: 100000 },
  })).status).toBe(200);

  const heldCart = await (await req('GET', `/api/cart?session=${checkoutSessionId}`, { cookie: buyerCookie })).json() as {
    heldSession?: { parcelFeeAgorot?: number } | null;
  };
  expect(heldCart.heldSession?.parcelFeeAgorot).toBe(2000);

  const submitted = await req('POST', `/api/checkout/${checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'جنين', landmark: 'قرب الدوار' } },
  });
  expect(submitted.status).toBe(201);
  const subJson = await submitted.json() as { orders: Array<{ quotedDeliveryFeeAgorot: number }> };
  expect(subJson.orders[0]?.quotedDeliveryFeeAgorot).toBe(2000);

  // Stale expectedDeliveryFeeAgorot on a new checkout start returns 409 CART_PRICE_CHANGED
  expect((await req('PUT', '/api/admin/settings/delivery-fee', {
    cookie: adminCookie,
    body: { parcelDeliveryFeeAgorot: 3500 },
  })).status).toBe(200);
  const staleCheckout = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: {
      fulfillmentMethod: 'direct_courier',
      expectedItemsAgorot: 8000,
      expectedDeliveryFeeAgorot: 2000,
      items: [{ listingId: 'lst_q', variantId: 'var_lst_q', quantity: 1 }],
    },
  });
  expect(staleCheckout.status).toBe(409);
  expect(await staleCheckout.json()).toMatchObject({ code: 'CART_PRICE_CHANGED' });

  // Stale expectedDeliveryFeeAgorot on a donation delivery request returns 409
  const createdAt = new Date('2026-12-30T18:00:00.000Z').toISOString();
  db.db.insert(listings).values({
    id: 'lst_don_q', sellerId: 'sel_q', sellerChannel: 'personal', listingType: 'donation', serviceMode: 'self',
    category: 'jackets', titleAr: 'جاكيت تبرع', descriptionAr: 'جيد', colorAr: 'أزرق', sizeLabel: 'M', sizeType: 'letter',
    condition: 'good', noKnownDefects: true, priceAgorot: 0, feeRateBps: 0, expectedFeeAgorot: 0, expectedProceedsAgorot: 0,
    isNegotiable: false, isInspected: false, area: 'جنين',
    fulfillmentOptionsJson: JSON.stringify(['shop_pickup', 'courier_delivery']), moderationStatus: 'active',
    normalizedText: 'donq', expiresAt: '2027-02-01T00:00:00.000Z', createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(listingVariants).values({
    id: 'var_don_q', listingId: 'lst_don_q', sizeLabel: 'M', colorAr: 'أزرق', physicalStock: 1, isInspected: false, createdAt,
  }).run();
  const staleDon = await req('POST', '/api/donations/listings/lst_don_q/requests', {
    cookie: buyerCookie,
    body: {
      fulfillmentMethod: 'recipient_paid_delivery',
      deliveryArea: 'جنين',
      deliveryLandmark: 'شارع حيفا، قرب البلدية',
      deliveryPhone: '0599111222',
      expectedDeliveryFeeAgorot: 2000,
    },
  });
  expect(staleDon.status).toBe(409);
});

it('upgrades a pre-fix migration-25 DB via migration 26 without missing columns or duplicate refund alerts', async () => {
  const { db, makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm_m26', 'admin', '+970599100031');
  const sellerCookie = makeUser('sel_m26', 'user', '+970599100032');
  const buyerCookie = makeUser('buy_m26', 'user', '+970599100033');
  makeListing('lst_m26', 'sel_m26');

  // Simulate a pre-2e6d807 DB at schema_migrations version 25: no quoted_delivery_fee_agorot column + legacy refund trigger
  db.sqlite.pragma('foreign_keys = OFF');
  db.sqlite.exec(`
    DROP TABLE checkout_sessions;
    CREATE TABLE checkout_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fulfillment_method TEXT NOT NULL,
      status TEXT NOT NULL,
      items_snapshot_json TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    DROP TRIGGER IF EXISTS trg_notif_order_status_updated;
    CREATE TRIGGER trg_notif_order_status_updated
    AFTER UPDATE OF status, custody_status, payment_status ON orders
    WHEN NEW.payment_status != OLD.payment_status AND NEW.payment_status IN ('partially_refunded', 'refunded')
    BEGIN
      INSERT OR IGNORE INTO notification_events (
        id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
        title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
        payload_json, delivery_status, created_at
      ) VALUES (
        'ntf_leg_' || NEW.id, NEW.buyer_id, 'orders', 'order_status_changed', 'order', NEW.id,
        'order_refund:' || NEW.id || ':legacy:buyer',
        'تم تسجيل استرداد المبلغ', 'قديم', 'سوق جنين للملابس', 'تحديث', '/orders?orderId=' || NEW.id,
        '{}', 'queued', NEW.updated_at
      );
    END;
    DELETE FROM schema_migrations WHERE version >= 26;
  `);
  db.sqlite.pragma('foreign_keys = ON');

  expect(runMigrations(db.sqlite)).toEqual([26, 27]);
  const cols = db.sqlite.prepare('PRAGMA table_info(checkout_sessions)').all() as Array<{ name: string }>;
  expect(cols.some((c) => c.name === 'quoted_delivery_fee_agorot')).toBe(true);
  expect((await req('GET', '/api/cart', { cookie: buyerCookie })).status).toBe(200);

  const started = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'shop_pickup', items: [{ listingId: 'lst_m26', variantId: 'var_lst_m26', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const sub = await (await req('POST', `/api/checkout/${started.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
  })).json() as { orders: Array<{ id: string }> };
  const ordId = sub.orders[0]!.id;
  await req('POST', `/api/seller/orders/${ordId}/confirm`, { cookie: sellerCookie });
  await req('POST', `/api/admin/orders/${ordId}/arrive-hub`, { cookie: adminCookie });
  expect((await req('POST', `/api/admin/orders/${ordId}/handover`, {
    cookie: adminCookie,
    body: { custodian: 'shop', actualCollectedAgorot: 8000, deliveryFeeAgorot: 0 },
  })).status).toBe(200);

  const refund = await processPartialOrderRefund(
    { db: db.db, sqlite: db.sqlite, cashProvider: new SimulatedCashCollectionAdapter(), now: () => new Date('2026-12-30T19:00:00.000Z') },
    'adm_m26', ordId, { reason: 'اختبار ترقية 26', principalAgorot: 2000, idempotencyKey: 'm26-ref-1' },
  );
  expect(refund.ok).toBe(true);
  const refundAlerts = db.sqlite
    .prepare("SELECT id FROM notification_events WHERE entity_id = ? AND title_ar LIKE '%استرداد%'")
    .all(ordId);
  expect(refundAlerts).toHaveLength(2);
});
