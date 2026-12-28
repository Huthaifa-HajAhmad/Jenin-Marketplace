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

it('Wave 5 remediation: enforces managed completeness after intake, rejects non-pending intake, rolls back photos on failed intake, and ignores completed siblings in parcel flag', async () => {
  const { db, mkUser, call, now } = setup();
  const createdAt = now().toISOString();
  const adminCookie = mkUser('adm', '+970599200021', 'admin');
  const sellerCookie = mkUser('sel', '+970599200022');
  mkUser('buy', '+970599200023');

  // Create incomplete managed jacket listing
  const created = await call('POST', '/api/seller/listings', sellerCookie, {
    sellerChannel: 'personal', editorMode: 'simple', listingType: 'sale', serviceMode: 'managed',
    category: 'jackets', titleAr: 'جاكيت للتحقق', descriptionAr: 'جاكيت بحالة جيدة جداً',
    colorAr: 'كحلي', sizeLabel: 'L', sizeType: 'letter', condition: 'good',
    noKnownDefects: true, defects: [], measurements: {}, priceAgorot: 10000, estimatedValueAgorot: 10000,
    fulfillmentOptions: ['shop_pickup'], area: 'جنين', photoIds: [],
  });
  expect(created.status).toBe(201);
  const { listing } = await created.json() as { listing: { id: string } };

  // M1: failed intake with valid photo but missing measurements must NOT attach the photo
  db.db.insert(listingPhotos).values({
    id: 'ph_staff_m1', uploaderId: 'adm', listingId: null, displayKey: 'm1.webp', thumbKey: 'm1-t.webp',
    width: 800, height: 1000, sortOrder: 0, createdAt,
  }).run();
  const failedIntake = await call('POST', `/api/admin/managed/${listing.id}/intake`, adminCookie, {
    photoIds: ['ph_staff_m1'],
  });
  expect(failedIntake.status).toBe(400);
  expect(db.db.select().from(listingPhotos).where(eq(listingPhotos.id, 'ph_staff_m1')).get()?.listingId).toBeNull();

  // Retry with the SAME photoId + complete measurements must succeed (200)
  const okIntake = await call('POST', `/api/admin/managed/${listing.id}/intake`, adminCookie, {
    photoIds: ['ph_staff_m1'], measurements: { chestWidthCm: 54, lengthCm: 68 },
  });
  expect(okIntake.status).toBe(200);
  expect(db.db.select().from(listingPhotos).where(eq(listingPhotos.id, 'ph_staff_m1')).get()?.listingId).toBe(listing.id);

  // H2: repeating intake on an already-active completed managed listing returns 200 unchanged
  const repeatIntake = await call('POST', `/api/admin/managed/${listing.id}/intake`, adminCookie, {});
  expect(repeatIntake.status).toBe(200);
  expect(db.db.select().from(listings).where(eq(listings.id, listing.id)).get()?.moderationStatus).toBe('active');

  // H1: after intake, seller edit stripping required measurements must be rejected (400)
  const stripEdit = await call('PATCH', `/api/seller/listings/${listing.id}`, sellerCookie, {
    measurements: {},
  });
  expect(stripEdit.status).toBe(400);

  // H1: ordinary moderation approve must reject (409) if a post-intake managed listing in pending_review is incomplete
  db.db.update(listings).set({ moderationStatus: 'pending_review', measurementsJson: '{}' })
    .where(eq(listings.id, listing.id)).run();
  const incompleteApprove = await call('POST', `/api/admin/moderation/listings/${listing.id}/decision`, adminCookie, {
    decision: 'approve',
  });
  expect(incompleteApprove.status).toBe(409);

  // H2: archived or rejected managed listing must reject intake (409) and remain archived/rejected
  db.db.update(listings).set({
    moderationStatus: 'archived', archiveReason: 'seller_manual', measurementsJson: '{"chestWidthCm":54,"lengthCm":68}',
  }).where(eq(listings.id, listing.id)).run();
  expect((await call('POST', `/api/admin/managed/${listing.id}/intake`, adminCookie, {})).status).toBe(409);
  expect(db.db.select().from(listings).where(eq(listings.id, listing.id)).get()?.moderationStatus).toBe('archived');

  db.db.update(listings).set({ moderationStatus: 'rejected' }).where(eq(listings.id, listing.id)).run();
  expect((await call('POST', `/api/admin/managed/${listing.id}/intake`, adminCookie, {})).status).toBe(409);
  expect(db.db.select().from(listings).where(eq(listings.id, listing.id)).get()?.moderationStatus).toBe('rejected');

  // L1: completed sibling order does NOT mark the sole remaining open order as an incomplete parcel
  db.db.insert(checkoutSessions).values({
    id: 'chk_l1', buyerId: 'buy', fulfillmentMethod: 'shop_pickup', status: 'submitted',
    itemsSnapshotJson: '[]', expiresAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(consolidationGroups).values({
    checkoutGroupId: 'grp_l1', buyerId: 'buy', fulfillmentMethod: 'shop_pickup',
    status: 'waiting_arrivals', createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(orders).values([
    {
      id: 'ord_l1_done', checkoutGroupId: 'grp_l1', checkoutSessionId: 'chk_l1', buyerId: 'buy', sellerId: 'sel',
      sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
      status: 'completed', custodyStatus: 'handed_over', paymentStatus: 'collected',
      subtotalAgorot: 5000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
      commissionRateBps: 500, commissionAgorot: 250, sellerProceedsAgorot: 4750, inboundCostAgorot: 0,
      returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
      confirmByAt: createdAt, readyByAt: createdAt, handedOverAt: createdAt, createdAt, updatedAt: createdAt,
    },
    {
      id: 'ord_l1_open', checkoutGroupId: 'grp_l1', checkoutSessionId: 'chk_l1', buyerId: 'buy', sellerId: 'adm',
      sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
      status: 'confirmed_preparing', custodyStatus: 'with_seller', paymentStatus: 'outstanding',
      subtotalAgorot: 6000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
      commissionRateBps: 500, commissionAgorot: 300, sellerProceedsAgorot: 5700, inboundCostAgorot: 0,
      returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
      confirmByAt: createdAt, readyByAt: createdAt, createdAt, updatedAt: createdAt,
    },
  ]).run();

  const openRes = await (await call('GET', '/api/admin/orders?state=open', adminCookie)).json() as {
    items: Array<{ id: string; isParcelIncomplete: boolean }>;
  };
  expect(openRes.items.find((o) => o.id === 'ord_l1_open')?.isParcelIncomplete).toBe(false);
});
