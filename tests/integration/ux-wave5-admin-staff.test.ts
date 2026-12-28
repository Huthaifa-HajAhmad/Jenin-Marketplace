import { eq } from 'drizzle-orm';
import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import {
  checkoutSessions,
  consolidationGroups,
  inspectionRequests,
  listingPhotos,
  listingReports,
  listingVariants,
  listings,
  orders,
  users,
} from '../../src/server/db/schema';
import { disputeCases } from '../../src/server/db/dispute-schema';
import { createApp } from '../../src/server/http/app';
import { addAdmin, ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { listPendingPhoneRequests } from '../../src/server/services/staff-confirmation';

function setup() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = () => new Date('2026-12-20T10:00:00.000Z');
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly: true, pilotPayments: 'cash_only' },
  });
  const mkUser = (id: string, phone: string, role: 'user' | 'staff' | 'admin' = 'user', shopName?: string) => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified: true, isAdultConfirmed: true,
      shopName: shopName ?? null, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };
  const call = (method: string, url: string, cookie: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { db, mkUser, call, now };
}

it('Wave 5: excludes openDisputes from admin.totalActionable, keeps is_adult_confirmed=0 in addAdmin, and gates owner-hours to admin', async () => {
  const { db, mkUser, call, now } = setup();
  const createdAt = now().toISOString();
  const adminCookie = mkUser('adm', '+970599200001', 'admin');
  const staffCookie = mkUser('stf', '+970599200002', 'staff');
  mkUser('buy', '+970599200003');
  mkUser('sel', '+970599200004');

  // Seed one open dispute and one checkout/order
  db.db.insert(checkoutSessions).values({
    id: 'chk_w5', buyerId: 'buy', fulfillmentMethod: 'shop_pickup', status: 'submitted',
    itemsSnapshotJson: '[]', expiresAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(orders).values({
    id: 'ord_w5', checkoutGroupId: 'grp_w5', checkoutSessionId: 'chk_w5', buyerId: 'buy', sellerId: 'sel',
    sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
    status: 'completed', custodyStatus: 'handed_over', paymentStatus: 'collected',
    subtotalAgorot: 9000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
    commissionRateBps: 500, commissionAgorot: 450, sellerProceedsAgorot: 8550, inboundCostAgorot: 0,
    returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: true,
    confirmByAt: createdAt, readyByAt: createdAt, handedOverAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(disputeCases).values({
    id: 'dsp_w5', orderId: 'ord_w5', buyerId: 'buy', sellerId: 'sel',
    openedById: 'buy', openedByRole: 'buyer', reason: 'undisclosed_defect', requestedRemedy: 'full_refund',
    detailsAr: 'عيب غير مذكور بالصورة', evidenceJson: '[]', disputedAmountAgorot: 9000,
    status: 'open_awaiting_response', responseDueAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();

  const counts = await (await call('GET', '/api/nav-counts', staffCookie)).json() as {
    admin: { openDisputes: number; totalActionable: number };
  };
  expect(counts.admin.openDisputes).toBe(1);
  expect(counts.admin.totalActionable).toBe(0);

  // addAdmin keeps isAdultConfirmed = false until first sign-in confirmation while saving aliasName
  expect(addAdmin(db.sqlite, { phone: '+970599200099', name: 'مدير جديد' }, createdAt)).toBe(true);
  const addedAdmin = db.db.select().from(users).where(eq(users.phoneE164, '+970599200099')).get();
  expect(addedAdmin).toMatchObject({ aliasName: 'مدير جديد', isAdultConfirmed: false });

  // owner-hours gated to admin only
  expect((await call('GET', '/api/admin/owner-hours', staffCookie)).status).toBe(403);
  expect((await call('POST', '/api/admin/owner-hours', staffCookie, {
    workDate: '2026-12-20', category: 'intake_inspection', durationMinutes: 30,
  })).status).toBe(403);
  expect((await call('GET', '/api/admin/owner-hours', adminCookie)).status).toBe(200);
  const created = await call('POST', '/api/admin/owner-hours', adminCookie, {
    workDate: '2026-12-20', category: 'intake_inspection', durationMinutes: 30,
  });
  expect(created.status).toBe(201);
  const { entry } = await created.json() as { entry: { id: string } };
  expect((await call('DELETE', `/api/admin/owner-hours/${entry.id}`, staffCookie)).status).toBe(403);
  expect((await call('DELETE', `/api/admin/owner-hours/${entry.id}`, adminCookie)).status).toBe(200);
});

it('Wave 5: enriches admin queues with thumbnails, missing managed fields, seller/pickup info, parcel status, and isAdmin phone flag', async () => {
  const { db, mkUser, call, now } = setup();
  const createdAt = now().toISOString();
  const staffCookie = mkUser('stf', '+970599200010', 'staff');
  mkUser('adm', '+970599200011', 'admin');
  mkUser('buy', '+970599200012');
  mkUser('sel', '+970599200013', 'user', 'بوتيك النور');

  db.db.insert(listings).values({
    id: 'l_mg', sellerId: 'sel', sellerChannel: 'personal', listingType: 'sale', serviceMode: 'managed',
    category: 'jackets', titleAr: 'معطف خلّيها علينا', descriptionAr: 'وصف المعطف',
    colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
    noKnownDefects: true, measurementsJson: '{}', priceAgorot: 10000,
    feeRateBps: 2000, expectedFeeAgorot: 2000, expectedProceedsAgorot: 8000,
    area: 'جنين', fulfillmentOptionsJson: '["shop_pickup"]', moderationStatus: 'pending_review',
    normalizedText: 'معطف', expiresAt: '2027-01-20T10:00:00.000Z', createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(listingVariants).values({
    id: 'v_mg', listingId: 'l_mg', sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1, createdAt,
  }).run();
  db.db.insert(listingPhotos).values({
    id: 'ph_1', uploaderId: 'sel', listingId: 'l_mg', displayKey: 'd1.webp', thumbKey: 't1.webp',
    width: 800, height: 1000, sortOrder: 0, createdAt,
  }).run();
  db.db.insert(listingReports).values({
    id: 'rep_1', listingId: 'l_mg', reporterId: 'buy', reason: 'other', details: 'بلاغ تجريبي',
    status: 'open', createdAt,
  }).run();
  db.db.insert(inspectionRequests).values({
    id: 'ins_1', listingId: 'l_mg', variantId: 'v_mg', requesterId: 'buy', sellerId: 'sel',
    status: 'confirmed_reserved', feeAgorot: 500, feeCollectionStatus: 'pending', createdAt, updatedAt: createdAt,
  }).run();

  const modRes = await (await call('GET', '/api/admin/moderation/listings?status=pending_review', staffCookie)).json() as {
    items: Array<{ id: string; thumbUrl: string | null; photoCount: number; missingMeasurements: string[] }>;
  };
  expect(modRes.items[0]).toMatchObject({
    id: 'l_mg', thumbUrl: '/uploads/t1.webp', photoCount: 1, missingMeasurements: ['chestWidthCm', 'lengthCm'],
  });

  const repRes = await (await call('GET', '/api/admin/reports', staffCookie)).json() as {
    items: Array<{ listingId: string; thumbUrl: string | null }>;
  };
  expect(repRes.items[0]).toMatchObject({ listingId: 'l_mg', thumbUrl: '/uploads/t1.webp' });

  const inspRes = await (await call('GET', '/api/admin/inspections', staffCookie)).json() as {
    items: Array<{ listingId: string; thumbUrl: string | null }>;
  };
  expect(inspRes.items[0]).toMatchObject({ listingId: 'l_mg', thumbUrl: '/uploads/t1.webp' });

  // Multi-seller consolidated shop_pickup order: one at_hub, one still with_seller
  db.db.insert(checkoutSessions).values({
    id: 'chk_p', buyerId: 'buy', fulfillmentMethod: 'shop_pickup', status: 'submitted',
    itemsSnapshotJson: '[]', expiresAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(consolidationGroups).values({
    checkoutGroupId: 'grp_p', buyerId: 'buy', fulfillmentMethod: 'shop_pickup',
    status: 'waiting_arrivals', createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(orders).values([
    {
      id: 'ord_p1', checkoutGroupId: 'grp_p', checkoutSessionId: 'chk_p', buyerId: 'buy', sellerId: 'sel',
      sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
      status: 'confirmed_preparing', custodyStatus: 'at_hub', paymentStatus: 'outstanding',
      subtotalAgorot: 9000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
      commissionRateBps: 500, commissionAgorot: 450, sellerProceedsAgorot: 8550, inboundCostAgorot: 0,
      returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
      confirmByAt: createdAt, readyByAt: createdAt, createdAt, updatedAt: createdAt,
    },
    {
      id: 'ord_p2', checkoutGroupId: 'grp_p', checkoutSessionId: 'chk_p', buyerId: 'buy', sellerId: 'stf',
      sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
      status: 'confirmed_preparing', custodyStatus: 'with_seller', paymentStatus: 'outstanding',
      subtotalAgorot: 8000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
      commissionRateBps: 500, commissionAgorot: 400, sellerProceedsAgorot: 7600, inboundCostAgorot: 0,
      returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
      confirmByAt: createdAt, readyByAt: createdAt, createdAt, updatedAt: createdAt,
    },
  ]).run();

  const ordRes = await (await call('GET', '/api/admin/orders?state=open', staffCookie)).json() as {
    items: Array<{ id: string; sellerDisplayName: string; buyerPhone: string | null; isParcelIncomplete: boolean }>;
  };
  const p1 = ordRes.items.find((o) => o.id === 'ord_p1');
  expect(p1).toMatchObject({ sellerDisplayName: 'بوتيك النور', buyerPhone: '+970599200012', isParcelIncomplete: true });

  // Pending phone request for an admin account flagged isAdmin = true
  db.sqlite.prepare(
    'INSERT INTO otp_challenges (id, phone_e164, code_hash, staff_confirmed, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?)',
  ).run('otp_adm', '+970599200011', 'h', '2026-12-20T10:30:00.000Z', createdAt);
  const pending = listPendingPhoneRequests(db.sqlite, now());
  expect(pending[0]?.isAdmin).toBe(true);
});
