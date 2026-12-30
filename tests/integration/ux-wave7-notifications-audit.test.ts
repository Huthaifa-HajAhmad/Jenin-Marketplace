import { expect, it, onTestFinished } from 'vitest';
import { buildLockScreenPreview } from '../../src/domain/notifications/rules';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { SimulatedCashCollectionAdapter } from '../../src/server/adapters/cash-collection';
import { openDatabase } from '../../src/server/db/connection';
import { runMigrations } from '../../src/server/db/migrations';
import {
  consolidationGroups,
  donationRequests,
  favorites,
  listingPhotos,
  listingVariants,
  listings,
  users,
} from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';
import { evaluateConsolidationGroupStatus } from '../../src/server/services/fulfillment-consolidation';
import { deliverQueuedNotifications } from '../../src/server/services/notification-delivery';
import { enqueueNotificationEvent } from '../../src/server/services/notification-queue-service';
import { processPartialOrderRefund, processRemainingFullOrderRefund } from '../../src/server/services/refund-execution';
import { evaluateSavedSearchMatches } from '../../src/server/services/saved-search-matcher';
import { processFullOrderRefund } from '../../src/server/services/settlement-service';
import { eq } from 'drizzle-orm';

function setup() {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  let clock = new Date('2026-12-30T10:00:00.000Z');
  const now = () => clock;
  const advanceHours = (h: number) => { clock = new Date(clock.getTime() + h * 3600_000); };
  const cashProvider = new SimulatedCashCollectionAdapter();
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    cashProvider,
    now,
    config: { inviteOnly: false, trustProxy: true },
  });

  const makeUser = (id: string, phone: string, role: 'user' | 'admin' = 'user') => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, area: 'جنين', phoneE164: phone, phoneVerified: true, isAdultConfirmed: true, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };

  const makeListing = (
    id: string,
    sellerId: string,
    opts?: { serviceMode?: 'self' | 'managed'; listingType?: 'sale' | 'donation'; priceAgorot?: number; fulfillment?: string[]; moderationStatus?: 'active' | 'pending_review' },
  ) => {
    const createdAt = now().toISOString();
    const isDon = opts?.listingType === 'donation';
    const price = isDon ? 0 : (opts?.priceAgorot ?? 10000);
    db.db.insert(listings).values({
      id, sellerId, sellerChannel: 'personal', listingType: opts?.listingType ?? 'sale',
      serviceMode: opts?.serviceMode ?? 'self', category: 'jackets', titleAr: `قطعة ${id}`,
      descriptionAr: 'وصف', colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter',
      condition: 'like_new', noKnownDefects: true, priceAgorot: price,
      feeRateBps: isDon ? 0 : opts?.serviceMode === 'managed' ? 2000 : 500,
      expectedFeeAgorot: 0, expectedProceedsAgorot: price,
      isNegotiable: false, isInspected: false, area: 'جنين',
      fulfillmentOptionsJson: JSON.stringify(opts?.fulfillment ?? ['shop_pickup', 'courier_delivery']),
      moderationStatus: opts?.moderationStatus ?? 'active',
      normalizedText: id, expiresAt: '2027-02-01T00:00:00.000Z', createdAt, updatedAt: createdAt,
    }).run();
    db.db.insert(listingVariants).values({
      id: `var_${id}`, listingId: id, sizeLabel: 'M', colorAr: 'أسود', physicalStock: 3, isInspected: false, createdAt,
    }).run();
    db.db.insert(listingPhotos).values({
      id: `ph_${id}`, uploaderId: sellerId, listingId: id, displayKey: `${id}.webp`, thumbKey: `${id}-t.webp`,
      width: 800, height: 1000, sortOrder: 0, createdAt,
    }).run();
  };

  const req = (method: string, url: string, cookie: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: {
        origin: 'http://localhost',
        cookie,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  const notifsFor = (userId: string) =>
    db.sqlite.prepare(
      'SELECT category, event_type, entity_id, title_ar, body_ar, action_path, delivery_status, lock_screen_body_ar FROM notification_events WHERE recipient_user_id = ? ORDER BY rowid ASC',
    ).all(userId) as Array<{
      category: string; event_type: string; entity_id: string; title_ar: string; body_ar: string;
      action_path: string; delivery_status: string; lock_screen_body_ar: string;
    }>;

  return { app, db, cashProvider, now, advanceHours, makeUser, makeListing, req, notifsFor };
}

it('H1, M1 & H3: order triggers are fulfillment-aware, actor-aware, avoid arrival duplicates, and alert on delayed choice', async () => {
  const { db, now, advanceHours, makeUser, makeListing, req, notifsFor } = setup();
  expect(runMigrations(db.sqlite)).toEqual([]);
  const adminCookie = makeUser('adm', '+970599000001', 'admin');
  const sellerCookie = makeUser('sel', '+970599000002');
  const buyerCookie = makeUser('buy', '+970599000003');
  makeListing('lst_mgr', 'sel', { serviceMode: 'managed' });
  makeListing('lst_dc', 'sel', { fulfillment: ['courier_delivery'] });
  makeListing('lst_hub', 'sel', { fulfillment: ['shop_pickup', 'courier_delivery'] });

  // 1) Managed order created directly in ready_for_handover
  const s1 = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_mgr', variantId: 'var_lst_mgr', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  await req('POST', `/api/checkout/${s1.checkoutSessionId}/submit`, buyerCookie);
  const mgrSellerNotifs = notifsFor('sel').filter((n) => n.title_ar.includes('خلّيها علينا'));
  expect(mgrSellerNotifs).toHaveLength(1);
  expect(mgrSellerNotifs[0]!.body_ar).not.toContain('أكّد');
  expect(notifsFor('buy').some((n) => n.title_ar.includes('جاهز للاستلام من المحل'))).toBe(true);

  // 2) Direct courier lifecycle: no seller self-notification on confirm/ready, accurate copy
  const s2 = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'direct_courier',
    items: [{ listingId: 'lst_dc', variantId: 'var_lst_dc', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  const sub2 = await (await req('POST', `/api/checkout/${s2.checkoutSessionId}/submit`, buyerCookie, {
    delivery: { town: 'نابلس', landmark: 'وسط البلد' },
  })).json() as { orders: Array<{ id: string }> };
  const dcId = sub2.orders[0]!.id;

  await req('POST', `/api/seller/orders/${dcId}/confirm`, sellerCookie);
  await req('POST', `/api/seller/orders/${dcId}/ready-for-courier`, sellerCookie, {});
  const sellerDcNotifs = notifsFor('sel').filter((n) => n.entity_id === dcId);
  expect(sellerDcNotifs.filter((n) => n.event_type === 'order_status_changed')).toHaveLength(0);
  const buyerDcNotifs = notifsFor('buy').filter((n) => n.entity_id === dcId && n.event_type === 'order_status_changed');
  expect(buyerDcNotifs.some((n) => n.body_ar.includes('بدأ تجهيزها'))).toBe(true);
  expect(buyerDcNotifs.some((n) => n.body_ar.includes('بانتظار استلام مندوب التوصيل'))).toBe(true);
  expect(buyerDcNotifs.every((n) => !n.body_ar.includes('المحل'))).toBe(true);

  await req('POST', `/api/admin/orders/${dcId}/dispatch-courier`, adminCookie);
  expect(notifsFor('buy').some((n) => n.entity_id === dcId && n.body_ar.includes('في طريقه إليك'))).toBe(true);
  expect(notifsFor('sel').some((n) => n.entity_id === dcId && n.title_ar.includes('استلم المندوب'))).toBe(true);

  // 3) Hub arrival sends ONE seller alert (not two), and buyer cancellation does NOT self-notify buyer
  const s3 = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_hub', variantId: 'var_lst_hub', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  const sub3 = await (await req('POST', `/api/checkout/${s3.checkoutSessionId}/submit`, buyerCookie))
    .json() as { checkoutGroupId: string; orders: Array<{ id: string }> };
  const hubId = sub3.orders[0]!.id;
  await req('POST', `/api/seller/orders/${hubId}/confirm`, sellerCookie);
  await req('POST', `/api/admin/orders/${hubId}/arrive-hub`, adminCookie);
  expect(notifsFor('sel').filter((n) => n.entity_id === hubId && n.event_type === 'order_status_changed')).toHaveLength(1);

  // 4) Delayed consolidation group notifies buyer once with /orders?groupId=...
  const s4 = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_hub', variantId: 'var_lst_hub', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  const sub4 = await (await req('POST', `/api/checkout/${s4.checkoutSessionId}/submit`, buyerCookie))
    .json() as { checkoutGroupId: string; orders: Array<{ id: string }> };
  await req('POST', `/api/orders/${sub4.orders[0]!.id}/cancel`, buyerCookie);
  expect(notifsFor('buy').filter((n) => n.entity_id === sub4.orders[0]!.id && n.title_ar === 'أُلغي طلبك')).toHaveLength(0);

  const s5 = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_hub', variantId: 'var_lst_hub', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  const sub5 = await (await req('POST', `/api/checkout/${s5.checkoutSessionId}/submit`, buyerCookie))
    .json() as { checkoutGroupId: string };
  advanceHours(30);
  evaluateConsolidationGroupStatus(db.db, sub5.checkoutGroupId, now());
  const delayed = notifsFor('buy').filter((n) => n.entity_id === sub5.checkoutGroupId && n.title_ar.includes('تأخر'));
  expect(delayed).toHaveLength(1);
  expect(delayed[0]!.action_path).toBe(`/orders?groupId=${sub5.checkoutGroupId}`);
  const grp = db.db.select().from(consolidationGroups).where(eq(consolidationGroups.checkoutGroupId, sub5.checkoutGroupId)).get();
  expect(grp?.status).toBe('delayed_buyer_choice');
});

it('H5, H2, H6, M5 & M7: refunds, digest priority, lock-screen safety, donations, declined inspections & repeated price drops', async () => {
  const { db, cashProvider, now, advanceHours, makeUser, makeListing, req, notifsFor } = setup();
  const adminCookie = makeUser('adm', '+970599000011', 'admin');
  const sellerCookie = makeUser('sel', '+970599000012');
  const buyerCookie = makeUser('buy', '+970599000013');
  makeListing('lst_ref', 'sel', { priceAgorot: 10000 });
  makeListing('lst_don', 'sel', { listingType: 'donation', moderationStatus: 'pending_review' });

  // H5: full refund never sends completed/delivery notification
  const s = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_ref', variantId: 'var_lst_ref', quantity: 1 }],
  })).json() as { checkoutSessionId: string };
  const sub = await (await req('POST', `/api/checkout/${s.checkoutSessionId}/submit`, buyerCookie))
    .json() as { orders: Array<{ id: string }> };
  const ordId = sub.orders[0]!.id;
  await req('POST', `/api/seller/orders/${ordId}/confirm`, sellerCookie);
  await req('POST', `/api/admin/orders/${ordId}/arrive-hub`, adminCookie);
  const handover = await req('POST', `/api/admin/orders/${ordId}/handover`, adminCookie, {
    custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0,
  });
  expect(handover.status).toBe(200);
  const completedCountBefore = notifsFor('sel').filter((n) => n.entity_id === ordId && n.title_ar.includes('تسليم وإتمام')).length;
  advanceHours(1);
  const refundRes = await processFullOrderRefund(
    { db: db.db, sqlite: db.sqlite, cashProvider, now },
    'adm',
    ordId,
    { reason: 'عيب' },
  );
  expect(refundRes.ok).toBe(true);
  const completedCountAfter = notifsFor('sel').filter((n) => n.entity_id === ordId && n.title_ar.includes('تسليم وإتمام')).length;
  expect(completedCountAfter).toBe(completedCountBefore);
  expect(notifsFor('sel').some((n) => n.entity_id === ordId && n.title_ar.includes('استرداد'))).toBe(true);
  expect(notifsFor('buy').some((n) => n.entity_id === ordId && n.title_ar.includes('استرداد'))).toBe(true);

  // H2: daily digest defers discovery ONLY, not orders
  db.sqlite.prepare(
    `INSERT INTO notification_preferences (user_id, digest_mode, quiet_hours_enabled, updated_at)
     VALUES ('buy', 'daily', 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET digest_mode = 'daily', quiet_hours_enabled = 0`,
  ).run(now().toISOString());
  enqueueNotificationEvent(db.sqlite, {
    recipientUserId: 'buy', category: 'orders', eventType: 'order_status_changed', entityType: 'order',
    entityId: 'ord_urg', dedupeKey: 'urg_1', titleAr: 'طلب عاجل', bodyAr: 'تأكيد مطلوب.',
  }, now());
  enqueueNotificationEvent(db.sqlite, {
    recipientUserId: 'buy', category: 'discovery', eventType: 'saved_search_match', entityType: 'listing',
    entityId: 'lst_disc', dedupeKey: 'disc_1', titleAr: 'قطعة مطابقة', bodyAr: 'سعر ₪50.',
  }, now());
  deliverQueuedNotifications({ sqlite: db.sqlite }, now(), 'buy');
  const buyQueue = notifsFor('buy');
  expect(buyQueue.find((n) => n.entity_id === 'ord_urg')?.delivery_status).toBe('delivered');
  expect(buyQueue.find((n) => n.entity_id === 'lst_disc')?.delivery_status).toBe('deferred_digest');

  // H6: lock-screen preview hides item details even when lockScreenPrivateMode is false; donation moderation uses donations category
  const preview = buildLockScreenPreview({
    category: 'orders',
    titleAr: 'عرض جديد على "معطف شتوي" بـ ₪90',
    bodyAr: 'سعر خاص ₪90',
    lockScreenPrivateMode: false,
  });
  expect(preview.lockScreenTitleAr).not.toContain('معطف');
  expect(preview.lockScreenBodyAr).not.toContain('₪');
  expect(preview.lockScreenBodyAr).not.toContain('معطف');

  await req('POST', '/api/admin/moderation/listings/lst_don/decision', adminCookie, { decision: 'approve' });
  expect(notifsFor('sel').find((n) => n.entity_id === 'lst_don')?.category).toBe('donations');

  // M5: donation decision copy & requestId deep-link
  const reqCreatedAt = now().toISOString();
  db.db.insert(donationRequests).values({
    id: 'don_req_1', listingId: 'lst_don', donorId: 'sel', requesterId: 'buy',
    fulfillmentMethod: 'shop_pickup', deliveryFeeAgorot: 0, status: 'pending',
    createdAt: reqCreatedAt, updatedAt: reqCreatedAt,
  }).run();
  expect(notifsFor('sel').find((n) => n.entity_id === 'don_req_1')?.action_path).toBe('/donations?tab=mine&requestId=don_req_1');
  db.sqlite.prepare("UPDATE donation_requests SET status = 'selected', updated_at = ? WHERE id = 'don_req_1'").run(now().toISOString());
  expect(notifsFor('buy').find((n) => n.entity_id === 'don_req_1')?.body_ar).toContain('اختارك المتبرع');

  // M7: repeated price drop 100 -> 80 -> 100 -> 80 emits two notifications
  db.db.insert(favorites).values({ userId: 'buy', listingId: 'lst_ref', createdAt: reqCreatedAt }).run();
  db.sqlite.prepare("UPDATE listings SET price_agorot = 8000, updated_at = '2026-12-30T11:01:00.000Z' WHERE id = 'lst_ref'").run();
  db.sqlite.prepare("UPDATE listings SET price_agorot = 10000, updated_at = '2026-12-30T11:02:00.000Z' WHERE id = 'lst_ref'").run();
  db.sqlite.prepare("UPDATE listings SET price_agorot = 8000, updated_at = '2026-12-30T11:03:00.000Z' WHERE id = 'lst_ref'").run();
  expect(notifsFor('buy').filter((n) => n.event_type === 'favorite_price_drop')).toHaveLength(2);
});

it('Finding 4 & Finding 6: repeated partial refunds emit distinct notifications and saved-search lock-screen titles hide user labels', async () => {
  const { db, cashProvider, now, advanceHours, makeUser, makeListing, req, notifsFor } = setup();
  const adminCookie = makeUser('adm2', '+970599000021', 'admin');
  const sellerCookie = makeUser('sel2', '+970599000022');
  const buyerCookie = makeUser('buy2', '+970599000023');
  makeListing('lst_multi', 'sel2', { priceAgorot: 10000 });
  db.sqlite.prepare("UPDATE listings SET title_ar = 'قميص كتان', normalized_text = 'قميص كتان' WHERE id = 'lst_multi'").run();
  db.sqlite.prepare("UPDATE listing_variants SET physical_stock = 3 WHERE id = 'var_lst_multi'").run();

  const started = await (await req('POST', '/api/checkout/start', buyerCookie, {
    fulfillmentMethod: 'shop_pickup',
    items: [{ listingId: 'lst_multi', variantId: 'var_lst_multi', quantity: 3 }],
  })).json() as { checkoutSessionId: string };
  const sub = await (await req('POST', `/api/checkout/${started.checkoutSessionId}/submit`, buyerCookie))
    .json() as { orders: Array<{ id: string }> };
  const ordId = sub.orders[0]!.id;
  await req('POST', `/api/seller/orders/${ordId}/confirm`, sellerCookie);
  await req('POST', `/api/admin/orders/${ordId}/arrive-hub`, adminCookie);
  expect((await req('POST', `/api/admin/orders/${ordId}/handover`, adminCookie, {
    custodian: 'shop', actualCollectedAgorot: 30000, deliveryFeeAgorot: 0,
  })).status).toBe(200);

  const refundCount = () =>
    [...notifsFor('buy2'), ...notifsFor('sel2')].filter((n) => n.entity_id === ordId && n.title_ar.includes('استرداد')).length;

  advanceHours(1);
  expect((await processPartialOrderRefund(
    { db: db.db, sqlite: db.sqlite, cashProvider, now },
    'adm2', ordId, { reason: 'استرداد أول', principalAgorot: 5000, idempotencyKey: 'ref-1' },
  )).ok).toBe(true);
  expect(refundCount()).toBe(2);

  advanceHours(1);
  expect((await processPartialOrderRefund(
    { db: db.db, sqlite: db.sqlite, cashProvider, now },
    'adm2', ordId, { reason: 'استرداد ثانٍ', principalAgorot: 5000, idempotencyKey: 'ref-2' },
  )).ok).toBe(true);
  expect(refundCount()).toBe(4);

  advanceHours(1);
  expect((await processRemainingFullOrderRefund(
    { db: db.db, sqlite: db.sqlite, cashProvider, now },
    'adm2', ordId, { reason: 'استرداد نهائي', idempotencyKey: 'ref-3' },
  )).ok).toBe(true);
  expect(refundCount()).toBe(6);

  const deliveryAlerts = notifsFor('buy2').filter((n) => n.entity_id === ordId && n.title_ar === 'تم تسليم طلبك بنجاح');
  expect(deliveryAlerts).toHaveLength(1);

  // Finding 6: lockScreenPrivateMode = false must NOT leak user-defined saved-search label in title_ar or lock_screen_title_ar
  makeListing('lst_ss', 'sel2', { priceAgorot: 9000 });
  const t = now().toISOString();
  db.sqlite.prepare(
    `INSERT INTO notification_preferences (user_id, lock_screen_private_mode, updated_at)
     VALUES ('buy2', 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET lock_screen_private_mode = 0`,
  ).run(t);
  db.sqlite.prepare(
    `INSERT INTO saved_searches (id, user_id, label_ar, category, is_active, last_checked_at, created_at, updated_at)
     VALUES ('ss_priv', 'buy2', 'هدية خاصة لزوجتي', 'jackets', 1, ?, ?, ?)`,
  ).run(t, t, t);
  evaluateSavedSearchMatches(db.sqlite, now(), { userId: 'buy2', savedSearchId: 'ss_priv' });
  const row = db.sqlite.prepare(
    `SELECT title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar
     FROM notification_events WHERE recipient_user_id = 'buy2' AND entity_id = 'ss_priv' LIMIT 1`,
  ).get() as { title_ar: string; body_ar: string; lock_screen_title_ar: string; lock_screen_body_ar: string } | undefined;
  expect(row).toBeDefined();
  expect(row!.title_ar).not.toContain('هدية خاصة لزوجتي');
  expect(row!.lock_screen_title_ar).not.toContain('هدية خاصة لزوجتي');
  expect(row!.body_ar).toContain('هدية خاصة لزوجتي');
  expect(row!.lock_screen_body_ar).not.toContain('هدية خاصة لزوجتي');
});
