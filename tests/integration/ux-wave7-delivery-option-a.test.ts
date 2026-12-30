import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { listingPhotos, listingVariants, listings, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';

function setup() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = () => new Date('2026-12-30T18:00:00.000Z');
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly: false, trustProxy: true, googleClientId: 'pilot.apps.googleusercontent.com' },
  });

  const makeUser = (
    id: string,
    opts: { role?: 'user' | 'staff' | 'admin'; phone?: string; phoneVerified?: boolean; area?: string; googleSub?: string },
  ) => {
    const createdAt = now().toISOString();
    const phone = opts.phone ?? `unverified-${id}`;
    db.db.insert(users).values({
      id,
      role: opts.role ?? 'user',
      aliasName: id,
      area: opts.area ?? 'جنين',
      phoneE164: phone,
      phoneVerified: opts.phoneVerified ?? !phone.startsWith('unverified-'),
      isAdultConfirmed: true,
      createdAt,
    }).run();
    if (opts.googleSub) {
      db.sqlite
        .prepare('INSERT INTO google_accounts (subject, user_id) VALUES (?, ?)')
        .run(opts.googleSub, id);
    }
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };

  const makeListing = (
    id: string,
    sellerId: string,
    opts: { fulfillment?: string[]; serviceMode?: 'self' | 'managed'; area?: string },
  ) => {
    const createdAt = now().toISOString();
    db.db.insert(listings).values({
      id,
      sellerId,
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: opts.serviceMode ?? 'self',
      category: 'jackets',
      titleAr: id,
      descriptionAr: 'وصف واضح للقطعة',
      colorAr: 'أسود',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      priceAgorot: 8000,
      feeRateBps: opts.serviceMode === 'managed' ? 2000 : 500,
      expectedFeeAgorot: opts.serviceMode === 'managed' ? 1600 : 400,
      expectedProceedsAgorot: opts.serviceMode === 'managed' ? 6400 : 7600,
      isNegotiable: false,
      isInspected: false,
      area: opts.area ?? 'جنين',
      fulfillmentOptionsJson: JSON.stringify(opts.fulfillment ?? ['shop_pickup', 'courier_delivery']),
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

  const req = (method: string, url: string, opts?: { cookie?: string; body?: unknown }) =>
    app.request(url, {
      method,
      headers: {
        origin: 'http://localhost',
        ...(opts?.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(opts?.cookie ? { cookie: opts.cookie } : {}),
      },
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  return { app, db, makeUser, makeListing, req };
}

it('blocks hub_delivery for out-of-Jenin courier-only listings and allows direct_courier', async () => {
  const { makeUser, makeListing, req } = setup();
  makeUser('sel_nablus', { area: 'نابلس', phone: '+970599100001' });
  const buyerCookie = makeUser('buy_1', { phone: '+970599100002' });
  makeListing('lst_nablus', 'sel_nablus', { fulfillment: ['courier_delivery'], area: 'نابلس' });

  const badStart = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'hub_delivery', items: [{ listingId: 'lst_nablus', variantId: 'var_lst_nablus', quantity: 1 }] },
  });
  expect(badStart.status).toBe(400);

  const okStart = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_nablus', variantId: 'var_lst_nablus', quantity: 1 }] },
  });
  expect(okStart.status).toBe(201);
  const { checkoutSessionId } = await okStart.json() as { checkoutSessionId: string };
  const sub = await req('POST', `/api/checkout/${checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'رام الله', landmark: 'قرب الدوار' } },
  });
  expect(sub.status).toBe(201);
});

it('starts managed direct_courier orders at_hub and ready_for_handover so staff can dispatch immediately', async () => {
  const { makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm', { role: 'admin', phone: '+970599100009' });
  makeUser('sel_m', { phone: '+970599100001' });
  const buyerCookie = makeUser('buy_m', { phone: '+970599100002' });
  makeListing('lst_managed', 'sel_m', { serviceMode: 'managed', fulfillment: ['shop_pickup', 'courier_delivery'] });

  const start = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_managed', variantId: 'var_lst_managed', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const sub = await (await req('POST', `/api/checkout/${start.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'طولكرم', landmark: 'وسط البلد' } },
  })).json() as { orders: Array<{ id: string; status: string; custodyStatus: string }> };
  const order = sub.orders[0]!;
  expect(order.status).toBe('ready_for_handover');
  expect(order.custodyStatus).toBe('at_hub');

  const dispatch = await req('POST', `/api/admin/orders/${order.id}/dispatch-courier`, { cookie: adminCookie });
  expect(dispatch.status).toBe(200);
  expect(await dispatch.json()).toMatchObject({ custodyStatus: 'dispatched_courier' });

  const handover = await req('POST', `/api/admin/orders/${order.id}/handover`, {
    cookie: adminCookie,
    body: { custodian: 'courier', actualCollectedAgorot: 10000, deliveryFeeAgorot: 2000 },
  });
  expect(handover.status).toBe(200);
});

it('runs full direct_courier lifecycle with Google-only seller pickup phone privacy and courier dispatch', async () => {
  const { db, makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm', { role: 'admin', phone: '+970599100009' });
  const sellerCookie = makeUser('sel_g', { area: 'قباطية', googleSub: 'sub-sel-g' });
  const buyerCookie = makeUser('buy_g', { area: 'رام الله', phone: '+970599100002' });
  makeListing('lst_dc', 'sel_g', { fulfillment: ['courier_delivery'], area: 'قباطية' });

  const start = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_dc', variantId: 'var_lst_dc', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const sub = await (await req('POST', `/api/checkout/${start.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'رام الله', landmark: 'شارع الإرسال' } },
  })).json() as { orders: Array<{ id: string }> };
  const orderId = sub.orders[0]!.id;

  // Seller confirms order; buyer cancellation is now blocked
  expect((await req('POST', `/api/seller/orders/${orderId}/confirm`, { cookie: sellerCookie })).status).toBe(200);
  expect((await req('POST', `/api/orders/${orderId}/cancel`, { cookie: buyerCookie })).status).toBe(409);

  // Google-only seller without phone must supply pickupPhone without mutating users.phone_e164
  const missingPhone = await req('POST', `/api/seller/orders/${orderId}/ready-for-courier`, {
    cookie: sellerCookie,
    body: {},
  });
  expect(missingPhone.status).toBe(400);
  expect(await missingPhone.json()).toMatchObject({ code: 'SELLER_PHONE_REQUIRED' });

  const ready = await req('POST', `/api/seller/orders/${orderId}/ready-for-courier`, {
    cookie: sellerCookie,
    body: { pickupPhone: '0598765432' },
  });
  expect(ready.status).toBe(200);
  expect(await ready.json()).toMatchObject({ status: 'ready_for_handover', hasPickupPhone: true });

  const sellerRow = db.sqlite.prepare('SELECT phone_e164, phone_verified FROM users WHERE id = ?').get('sel_g') as {
    phone_e164: string;
    phone_verified: number;
  };
  expect(sellerRow.phone_e164).toBe('unverified-sel_g');
  expect(sellerRow.phone_verified).toBe(0);

  // Buyer cancel remains blocked in ready_for_handover on direct_courier
  expect((await req('POST', `/api/orders/${orderId}/cancel`, { cookie: buyerCookie })).status).toBe(409);

  // Staff see both sellerArea/sellerPhone and buyer delivery address/phone
  const adminOrders = await (await req('GET', '/api/admin/orders?state=open', { cookie: adminCookie })).json() as {
    items: Array<{
      id: string;
      sellerArea: string | null;
      sellerPhone: string | null;
      delivery: { town: string; landmark: string; phone: string | null } | null;
    }>;
  };
  const admRow = adminOrders.items.find((o) => o.id === orderId);
  expect(admRow?.sellerArea).toBe('قباطية');
  expect(admRow?.sellerPhone).toBe('+970598765432');
  expect(admRow?.delivery).toMatchObject({ town: 'رام الله', landmark: 'شارع الإرسال', phone: '+970599100002' });

  // Neither buyer nor seller views leak counterparty contact details
  const sellerView = JSON.stringify(await (await req('GET', '/api/orders/seller', { cookie: sellerCookie })).json());
  expect(sellerView).not.toContain('شارع الإرسال');
  expect(sellerView).not.toContain('+970599100002');
  const buyerView = JSON.stringify(await (await req('GET', '/api/orders/buyer', { cookie: buyerCookie })).json());
  expect(buyerView).not.toContain('+970598765432');
  expect(buyerView).not.toContain('قباطية');

  // Staff dispatch to courier, then complete handover & verify courier cash tracking
  expect((await req('POST', `/api/admin/orders/${orderId}/dispatch-courier`, { cookie: adminCookie })).status).toBe(200);
  expect((await req('POST', `/api/admin/orders/${orderId}/dispatch-courier`, { cookie: adminCookie })).status).toBe(409);

  const handover = await req('POST', `/api/admin/orders/${orderId}/handover`, {
    cookie: adminCookie,
    body: { custodian: 'courier', actualCollectedAgorot: 10000, deliveryFeeAgorot: 2000 },
  });
  expect(handover.status).toBe(200);

  const courierCash = await (await req('GET', '/api/admin/courier-cash', { cookie: adminCookie })).json() as {
    items: Array<{ orderId: string; amountAgorot: number }>;
  };
  expect(courierCash.items.find((c) => c.orderId === orderId)?.amountAgorot).toBe(10000);
});

it('blocks single-seller hub_delivery (including multi-mode & inspection) and blocks dispatch before seller readiness', async () => {
  const { makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm_b', { role: 'admin', phone: '+970599100019' });
  const sellerCookie = makeUser('sel_b', { area: 'جنين', googleSub: 'sub-sel-b' });
  const buyerCookie = makeUser('buy_b', { area: 'جنين', phone: '+970599100012' });
  makeListing('lst_self', 'sel_b', { serviceMode: 'self', fulfillment: ['shop_pickup', 'courier_delivery'] });
  makeListing('lst_mgd', 'sel_b', { serviceMode: 'managed', fulfillment: ['shop_pickup', 'courier_delivery'] });

  // Single item hub_delivery rejected
  const singleHub = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'hub_delivery', items: [{ listingId: 'lst_self', variantId: 'var_lst_self', quantity: 1 }] },
  });
  expect(singleHub.status).toBe(400);

  // Two buckets (self + managed) from the SAME seller still rejected
  const sameSellerHub = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: {
      fulfillmentMethod: 'hub_delivery',
      items: [
        { listingId: 'lst_self', variantId: 'var_lst_self', quantity: 1 },
        { listingId: 'lst_mgd', variantId: 'var_lst_mgd', quantity: 1 },
      ],
    },
  });
  expect(sameSellerHub.status).toBe(400);

  // Inspection decision rejects hub_delivery
  const inspReq = await (await req('POST', '/api/listings/lst_self/inspections/request', {
    cookie: buyerCookie,
    body: { variantId: 'var_lst_self' },
  })).json() as { inspection: { id: string } };
  expect((await req('POST', `/api/seller/inspections/${inspReq.inspection.id}/confirm`, { cookie: sellerCookie })).status).toBe(200);
  expect((await req('POST', `/api/admin/inspections/${inspReq.inspection.id}/report`, {
    cookie: adminCookie,
    body: { finding: 'match', reportNotes: 'مطابق تماماً' },
  })).status).toBe(200);
  const badInspDecide = await req('POST', `/api/inspections/${inspReq.inspection.id}/decide`, {
    cookie: buyerCookie,
    body: { action: 'proceed_to_checkout', fulfillmentMethod: 'hub_delivery' },
  });
  expect(badInspDecide.status).toBe(400);
  expect((await req('POST', `/api/inspections/${inspReq.inspection.id}/decide`, {
    cookie: buyerCookie,
    body: { action: 'decline', fulfillmentMethod: 'direct_courier' },
  })).status).toBe(200);

  // Direct courier dispatch before seller readiness (confirmed_preparing, no phone) is rejected with 409
  const dcStart = await (await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'direct_courier', items: [{ listingId: 'lst_self', variantId: 'var_lst_self', quantity: 1 }] },
  })).json() as { checkoutSessionId: string };
  const dcSub = await (await req('POST', `/api/checkout/${dcStart.checkoutSessionId}/submit`, {
    cookie: buyerCookie,
    body: { delivery: { town: 'جنين', landmark: 'شارع حيفا' } },
  })).json() as { orders: Array<{ id: string }> };
  const dcOrderId = dcSub.orders[0]!.id;
  expect((await req('POST', `/api/seller/orders/${dcOrderId}/confirm`, { cookie: sellerCookie })).status).toBe(200);
  expect((await req('POST', `/api/admin/orders/${dcOrderId}/dispatch-courier`, { cookie: adminCookie })).status).toBe(409);
});

it('exposes hasInspectionHold on cart items and accepts hub_delivery for mixed inspected + shop-eligible carts', async () => {
  const { makeUser, makeListing, req } = setup();
  const adminCookie = makeUser('adm_mi', { role: 'admin', phone: '+970599100029' });
  const sellerACookie = makeUser('sel_mi_a', { area: 'نابلس', phone: '+970599100021' });
  makeUser('sel_mi_b', { area: 'جنين', phone: '+970599100022' });
  const buyerCookie = makeUser('buy_mi', { area: 'جنين', phone: '+970599100023' });

  makeListing('lst_mi_a', 'sel_mi_a', { serviceMode: 'self', fulfillment: ['courier_delivery'], area: 'نابلس' });
  makeListing('lst_mi_b', 'sel_mi_b', { serviceMode: 'self', fulfillment: ['shop_pickup', 'courier_delivery'], area: 'جنين' });

  const insp = await (await req('POST', '/api/listings/lst_mi_a/inspections/request', {
    cookie: buyerCookie,
    body: { variantId: 'var_lst_mi_a' },
  })).json() as { inspection: { id: string } };
  expect((await req('POST', `/api/seller/inspections/${insp.inspection.id}/confirm`, { cookie: sellerACookie })).status).toBe(200);
  expect((await req('POST', `/api/admin/inspections/${insp.inspection.id}/report`, {
    cookie: adminCookie,
    body: { finding: 'match', reportNotes: 'مطابق تماماً' },
  })).status).toBe(200);

  expect((await req('POST', '/api/cart/items', {
    cookie: buyerCookie,
    body: { listingId: 'lst_mi_a', variantId: 'var_lst_mi_a', quantity: 1 },
  })).status).toBe(201);
  expect((await req('POST', '/api/cart/items', {
    cookie: buyerCookie,
    body: { listingId: 'lst_mi_b', variantId: 'var_lst_mi_b', quantity: 1 },
  })).status).toBe(201);

  const cart = await (await req('GET', '/api/cart', { cookie: buyerCookie })).json() as {
    groups: Array<{ sellerId: string; items: Array<{ listingId: string; hasInspectionHold?: boolean }> }>;
  };
  const itemA = cart.groups.flatMap((g) => g.items).find((i) => i.listingId === 'lst_mi_a');
  const itemB = cart.groups.flatMap((g) => g.items).find((i) => i.listingId === 'lst_mi_b');
  expect(itemA?.hasInspectionHold).toBe(true);
  expect(Boolean(itemB?.hasInspectionHold)).toBe(false);

  const started = await req('POST', '/api/checkout/start', {
    cookie: buyerCookie,
    body: { fulfillmentMethod: 'hub_delivery' },
  });
  expect(started.status).toBe(201);
});
