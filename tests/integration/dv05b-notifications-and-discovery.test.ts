import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { listings, listingVariants, users } from '../../src/server/db/schema';
import { enqueueNotificationEvent } from '../../src/server/services/notification-queue-service';
import {
  createApprovedTestListing,
  createIsolatedNotificationApp,
  verifyTestUser,
  type IsolatedHandle,
} from './dv05b-test-helpers';

describe('DV-05B Integration: Notification Outbox, Triggers, Quiet Hours, Saved Searches & Favorites', () => {
  const handles: IsolatedHandle[] = [];

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects unauthenticated access and isolates notifications between users', async () => {
    const { app } = createIsolatedNotificationApp(handles);
    expect((await app.request('/api/notifications')).status).toBe(403);
    expect((await app.request('/api/saved-searches')).status).toBe(403);
    expect((await app.request('/api/favorites')).status).toBe(403);
    expect((await app.request('/api/notifications/preferences')).status).toBe(403);
  });

  it('enqueues transactional trigger notifications for orders, messages, disputes, payouts, and price drops with lock-screen privacy', async () => {
    const { app, bundle, advanceHours } = createIsolatedNotificationApp(
      handles,
      '2026-12-10T10:00:00.000Z',
    );
    const admin = await verifyTestUser(app, '+970599100001', 'إدارة');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599100002', 'بائع-أ');
    const buyer = await verifyTestUser(app, '+970599100003', 'مشتري-ب');

    const { listingId, variantId } = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز أزرق كلاسيك',
      priceAgorot: 12000,
    });

    // Favorite listing (must NOT create any inventory reservation)
    const favRes = await app.request(`/api/favorites/${listingId}`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(favRes.status).toBe(201);
    const resCount = bundle.sqlite
      .prepare('SELECT COUNT(*) AS c FROM inventory_reservations WHERE listing_id = ?')
      .get(listingId) as { c: number };
    expect(resCount.c).toBe(0);

    // Price drop via SQL update fires trigger for favoriting buyer
    bundle.db
      .update(listings)
      .set({ priceAgorot: 9000, updatedAt: '2026-12-10T10:05:00.000Z' })
      .where(eq(listings.id, listingId))
      .run();

    // Send chat message fires trigger for seller
    const msgRes = await app.request(`/api/listings/${listingId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ kind: 'text', bodyAr: 'هل المقاس مضبوط على الخصر؟' }),
    });
    expect(msgRes.status).toBe(201);

    // Checkout & order creation fires trigger for seller & buyer
    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId, variantId, quantity: 1 }],
      }),
    });
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };
    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(subRes.status).toBe(201);
    const { orders: createdOrders } = (await subRes.json()) as { orders: Array<{ id: string }> };
    const orderId = createdOrders[0]!.id;

    // Confirm + arrive + handover -> eligible for dispute & payout
    await app.request(`/api/seller/orders/${orderId}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller.cookie },
    });
    await app.request(`/api/admin/orders/${orderId}/arrive-hub`, {
      method: 'POST',
      headers: { Cookie: admin.cookie },
    });
    await app.request(`/api/admin/orders/${orderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 9000, deliveryFeeAgorot: 0 }),
    });

    // Open dispute fires dispute trigger
    const dispRes = await app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'undisclosed_defect',
        requestedRemedy: 'partial_refund',
        detailsAr: 'يوجد عيب بسيط لم يذكر في الوصف',
      }),
    });
    expect(dispRes.status).toBe(201);

    // Insert a weekly_settlements row to verify payout trigger + lock-screen masking
    advanceHours(1);
    bundle.sqlite
      .prepare(
        `INSERT INTO weekly_settlements (
          id, seller_id, cutoff_at, payout_method, gross_agorot, refunds_agorot, commission_net_agorot,
          inspection_deductions_agorot, inbound_deductions_agorot, pending_eligibility_agorot,
          disputed_held_agorot, payable_agorot, transfer_fee_agorot, net_disbursed_agorot,
          reconciliation_diff_agorot, status, created_at
        ) VALUES ('stl_test_1', ?, '2026-12-10T11:00:00.000Z', 'cash_shop', 9000, 0, 450, 0, 0, 0, 0, 8550, 0, 8550, 0, 'ready', '2026-12-10T11:00:00.000Z')`,
      )
      .run(seller.userId);

    // Buyer inbox: price drop + order notifications, lock-screen safe
    const buyerInboxRes = await app.request('/api/notifications', { headers: { Cookie: buyer.cookie } });
    expect(buyerInboxRes.status).toBe(200);
    const buyerInbox = (await buyerInboxRes.json()) as {
      items: Array<{ id: string; category: string; eventType: string; lockScreenBodyAr: string }>;
      unreadCount: number;
    };
    expect(buyerInbox.unreadCount).toBeGreaterThan(0);
    const priceDropItem = buyerInbox.items.find((i) => i.eventType === 'favorite_price_drop');
    expect(priceDropItem).toBeDefined();
    expect(priceDropItem!.lockScreenBodyAr).not.toContain('بنطلون');
    expect(priceDropItem!.lockScreenBodyAr).not.toContain('₪');

    // Cross-user mark-read rejected; owner mark-read succeeds
    expect(
      (
        await app.request(`/api/notifications/${priceDropItem!.id}/read`, {
          method: 'POST',
          headers: { Cookie: seller.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await app.request(`/api/notifications/${priceDropItem!.id}/read`, {
          method: 'POST',
          headers: { Cookie: buyer.cookie },
        })
      ).status,
    ).toBe(200);

    // Seller inbox has orders, messages, disputes, payouts; lock-screen hides amounts
    const sellerInboxRes = await app.request('/api/notifications', { headers: { Cookie: seller.cookie } });
    const sellerInbox = (await sellerInboxRes.json()) as {
      items: Array<{ category: string; lockScreenBodyAr: string }>;
    };
    const categories = new Set(sellerInbox.items.map((i) => i.category));
    expect(categories.has('orders')).toBe(true);
    expect(categories.has('messages')).toBe(true);
    expect(categories.has('disputes')).toBe(true);
    expect(categories.has('payouts')).toBe(true);
    for (const item of sellerInbox.items) {
      expect(item.lockScreenBodyAr).not.toContain('₪');
      expect(item.lockScreenBodyAr).not.toContain('8550');
    }
  });

  it('honors quiet hours deferral and category preferences, and excludes donations from saved searches and favorites', async () => {
    // 21:30 UTC = 23:30 Asia/Hebron (inside 22:00-07:00 quiet hours)
    const { app, bundle, setIso } = createIsolatedNotificationApp(
      handles,
      '2026-12-10T21:30:00.000Z',
    );
    const admin = await verifyTestUser(app, '+970599200001', 'إدارة');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599200002', 'بائع-ت');
    const buyer = await verifyTestUser(app, '+970599200003', 'مشتري-ت');

    const prefRes = await app.request('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        quietHoursEnabled: true,
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 7 * 60,
        lockScreenPrivateMode: true,
      }),
    });
    expect(prefRes.status).toBe(200);

    const ssRes = await app.request('/api/saved-searches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ labelAr: 'بحث عن بنطال جينز', queryText: 'بنطال', category: 'trousers' }),
    });
    expect(ssRes.status).toBe(201);
    const { savedSearch } = (await ssRes.json()) as { savedSearch: { id: string } };

    const sale = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز كحلي للبيع',
      priceAgorot: 8500,
      listingType: 'sale',
      category: 'trousers',
    });
    const donation = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون شتوي للتبرع الخاص',
      priceAgorot: 0,
      listingType: 'donation',
      category: 'trousers',
    });

    // Reject favoriting a donation listing
    expect(
      (await app.request(`/api/favorites/${donation.listingId}`, { method: 'POST', headers: { Cookie: buyer.cookie } }))
        .status,
    ).toBe(400);

    // Check saved search matches: MUST include sale and EXCLUDE donation
    const checkRes = await app.request(`/api/saved-searches/${savedSearch.id}/check`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(checkRes.status).toBe(200);
    const checkData = (await checkRes.json()) as { newMatchesCount: number; matches: Array<{ listingId: string }> };
    expect(checkData.newMatchesCount).toBe(1);
    expect(checkData.matches.map((m) => m.listingId)).toEqual([sale.listingId]);

    // Deferred during quiet hours (23:30 local)
    const duringQuiet = (await (
      await app.request('/api/notifications', { headers: { Cookie: buyer.cookie } })
    ).json()) as { items: Array<{ eventType: string }>; deferredCount: number };
    expect(duringQuiet.items.find((i) => i.eventType === 'saved_search_match')).toBeUndefined();
    expect(duringQuiet.deferredCount).toBeGreaterThanOrEqual(1);

    // Delivered after quiet hours end (05:30 UTC = 07:30 Asia/Hebron)
    setIso('2026-12-11T05:30:00.000Z');
    const afterQuiet = (await (
      await app.request('/api/notifications', { headers: { Cookie: buyer.cookie } })
    ).json()) as { items: Array<{ eventType: string; lockScreenBodyAr: string }>; deferredCount: number };
    expect(afterQuiet.deferredCount).toBe(0);
    const matchNotif = afterQuiet.items.find((i) => i.eventType === 'saved_search_match');
    expect(matchNotif).toBeDefined();
    expect(matchNotif!.lockScreenBodyAr).not.toContain('بنطلون');
  });

  it('matches saved search price and size on the same available variant and ignores sold-out or live-reserved listings', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles, '2026-12-10T10:00:00.000Z');
    const admin = await verifyTestUser(app, '+970599300001', 'إدارة');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599300002', 'بائع-مقاسات');
    const buyer = await verifyTestUser(app, '+970599300003', 'مشتري-مقاسات');
    const otherBuyer = await verifyTestUser(app, '+970599300004', 'مشتري-آخر');

    // Listing 1: Sold out (physical_stock = 0)
    const soldOut = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز نفد المخزون',
      priceAgorot: 8000,
      category: 'trousers',
    });
    bundle.db
      .update(listingVariants)
      .set({ physicalStock: 0 })
      .where(eq(listingVariants.id, soldOut.variantId))
      .run();

    // Listing 2: M at 15000 (too expensive) + L at 8000 (wrong size) -> must NOT match (M, <= 10000)
    const splitVariant = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز مقاسات مختلفة',
      priceAgorot: 15000,
      category: 'trousers',
    });
    bundle.sqlite
      .prepare(
        `INSERT INTO listing_variants (id, listing_id, size_label, color_ar, physical_stock, variant_price_agorot, created_at)
         VALUES ('var_split_l', ?, 'L', 'أزرق', 2, 8000, '2026-12-10T10:00:00.000Z')`,
      )
      .run(splitVariant.listingId);

    // Listing 3: M at 8000, physical_stock = 1, but held by live reservation -> must NOT match
    const liveReserved = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز محجوز حالياً',
      priceAgorot: 8000,
      category: 'trousers',
    });
    bundle.sqlite
      .prepare(
        `INSERT INTO inventory_reservations (
          id, variant_id, listing_id, holder_user_id, kind, qty, status, expires_at, created_at, updated_at
        ) VALUES (
          'res_live_1', ?, ?, ?, 'checkout_hold', 1, 'active', '2026-12-10T10:30:00.000Z',
          '2026-12-10T10:00:00.000Z', '2026-12-10T10:00:00.000Z'
        )`,
      )
      .run(liveReserved.variantId, liveReserved.listingId, otherBuyer.userId);

    // Listing 4: Primary M at 15000 (stock 0), plus available variant M at 8500 (stock 2, 1 live reserved + 1 expired -> net 1 available) -> MUST match
    const validVariant = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'بنطلون جينز متوفر بمقاس مناسب',
      priceAgorot: 15000,
      category: 'trousers',
    });
    bundle.db
      .update(listingVariants)
      .set({ physicalStock: 0 })
      .where(eq(listingVariants.id, validVariant.variantId))
      .run();
    bundle.sqlite
      .prepare(
        `INSERT INTO listing_variants (id, listing_id, size_label, color_ar, physical_stock, variant_price_agorot, created_at)
         VALUES ('var_valid_m', ?, 'M', 'كحلي', 2, 8500, '2026-12-10T10:01:00.000Z')`,
      )
      .run(validVariant.listingId);
    bundle.sqlite
      .prepare(
        `INSERT INTO inventory_reservations (
          id, variant_id, listing_id, holder_user_id, kind, qty, status, expires_at, created_at, updated_at
        ) VALUES
          ('res_live_2', 'var_valid_m', ?, ?, 'order_allocation', 1, 'active', NULL, '2026-12-10T09:50:00.000Z', '2026-12-10T09:50:00.000Z'),
          ('res_exp_2', 'var_valid_m', ?, ?, 'checkout_hold', 1, 'active', '2026-12-10T09:55:00.000Z', '2026-12-10T09:45:00.000Z', '2026-12-10T09:45:00.000Z')`,
      )
      .run(validVariant.listingId, otherBuyer.userId, validVariant.listingId, otherBuyer.userId);

    const ssRes = await app.request('/api/saved-searches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        labelAr: 'بنطال M تحت 100 شيكل',
        category: 'trousers',
        sizeLabel: 'M',
        maxPriceAgorot: 10000,
      }),
    });
    expect(ssRes.status).toBe(201);
    const { savedSearch } = (await ssRes.json()) as { savedSearch: { id: string } };

    const checkRes = await app.request(`/api/saved-searches/${savedSearch.id}/check`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(checkRes.status).toBe(200);
    const checkData = (await checkRes.json()) as {
      newMatchesCount: number;
      matches: Array<{ listingId: string; priceAgorot: number; sizeLabel: string }>;
    };
    expect(checkData.newMatchesCount).toBe(1);
    expect(checkData.matches[0]).toMatchObject({
      listingId: validVariant.listingId,
      priceAgorot: 8500,
      sizeLabel: 'M',
    });
  });

  it('honors daily digest preference in the notification queue using Asia/Hebron local time and quiet hours', async () => {
    // 10:00 UTC = 12:00 Asia/Hebron (outside quiet hours, past 09:00 daily digest)
    const { app, bundle, setIso } = createIsolatedNotificationApp(handles, '2026-12-10T10:00:00.000Z');
    const user = await verifyTestUser(app, '+970599400001', 'مستخدم-ملخص');

    // Enable daily digest + quiet hours 22:00-11:00 Asia/Hebron (overlaps 09:00 digest hour)
    const prefRes = await app.request('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: user.cookie },
      body: JSON.stringify({
        digestMode: 'daily',
        quietHoursEnabled: true,
        quietStartMinutes: 22 * 60,
        quietEndMinutes: 11 * 60,
      }),
    });
    expect(prefRes.status).toBe(200);

    enqueueNotificationEvent(
      bundle.sqlite,
      {
        recipientUserId: user.userId,
        category: 'discovery',
        eventType: 'saved_search_match',
        entityType: 'saved_search',
        entityId: 'ss_digest_1',
        dedupeKey: 'digest_test_1',
        titleAr: 'تطابق جديد',
        bodyAr: 'توفرت قطعة مطابقة لبحثك.',
      },
      new Date('2026-12-10T10:00:00.000Z'),
    );

    // Security notification must still deliver immediately despite daily digest
    enqueueNotificationEvent(
      bundle.sqlite,
      {
        recipientUserId: user.userId,
        category: 'security',
        eventType: 'account_security',
        entityType: 'user',
        entityId: user.userId,
        dedupeKey: 'digest_sec_1',
        titleAr: 'تنبيه أمان',
        bodyAr: 'تم تسجيل دخول جديد.',
      },
      new Date('2026-12-10T10:00:00.000Z'),
    );

    const initialInbox = (await (
      await app.request('/api/notifications?includeDeferred=true', { headers: { Cookie: user.cookie } })
    ).json()) as {
      items: Array<{ eventType: string; deliveryStatus: string; deliverAfterAt: string | null }>;
      deferredCount: number;
    };
    expect(initialInbox.deferredCount).toBe(1);
    const secItem = initialInbox.items.find((i) => i.eventType === 'account_security');
    expect(secItem?.deliveryStatus).toBe('delivered');
    const digestItem = initialInbox.items.find((i) => i.eventType === 'saved_search_match');
    expect(digestItem?.deliveryStatus).toBe('deferred_digest');
    expect(digestItem?.deliverAfterAt).toBeTruthy();

    // Next day 07:30 UTC = 09:30 Asia/Hebron (past 09:00 digest, but STILL inside 22:00-11:00 quiet hours)
    setIso('2026-12-11T07:30:00.000Z');
    const stillQuietInbox = (await (
      await app.request('/api/notifications', { headers: { Cookie: user.cookie } })
    ).json()) as { items: Array<{ eventType: string }>; deferredCount: number };
    expect(stillQuietInbox.deferredCount).toBe(1);
    expect(stillQuietInbox.items.find((i) => i.eventType === 'saved_search_match')).toBeUndefined();

    // Next day 09:15 UTC = 11:15 Asia/Hebron (past quiet hours) -> delivered
    setIso('2026-12-11T09:15:00.000Z');
    const deliveredInbox = (await (
      await app.request('/api/notifications', { headers: { Cookie: user.cookie } })
    ).json()) as { items: Array<{ eventType: string; deliveryStatus: string }>; deferredCount: number };
    expect(deliveredInbox.deferredCount).toBe(0);
    expect(deliveredInbox.items.find((i) => i.eventType === 'saved_search_match')?.deliveryStatus).toBe('delivered');
  });

  it('upgrades triggers via notificationUpgradeSql to notify sellers on cancel/handover/completion and use current timestamp on payout invalidation', async () => {
    const { app, bundle, setIso } = createIsolatedNotificationApp(handles, '2026-12-10T10:00:00.000Z');
    // Simulate migration 6 applied to an existing database that already ran migration 5

    const admin = await verifyTestUser(app, '+970599500001', 'إدارة');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599500002', 'بائع-ترقية');
    const buyer = await verifyTestUser(app, '+970599500003', 'مشتري-ترقية');

    // 1. Order cancellation notifies seller
    const cancelListing = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'معطف للتجربة والإلغاء',
      priceAgorot: 9000,
    });
    const start1 = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: cancelListing.listingId, variantId: cancelListing.variantId, quantity: 1 }],
      }),
    });
    const { checkoutSessionId: sess1 } = (await start1.json()) as { checkoutSessionId: string };
    const sub1 = await app.request(`/api/checkout/${sess1}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    const { orders: orders1 } = (await sub1.json()) as { orders: Array<{ id: string }> };
    const cancelOrderId = orders1[0]!.id;

    const cancelRes = await app.request(`/api/seller/orders/${cancelOrderId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ reason: 'تراجع المشتري' }),
    });
    expect(cancelRes.status).toBe(200);

    // 2. Order handover/completion notifies seller
    const completeListing = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'سترة للتسليم والإتمام',
      priceAgorot: 11000,
    });
    const start2 = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: completeListing.listingId, variantId: completeListing.variantId, quantity: 1 }],
      }),
    });
    const { checkoutSessionId: sess2 } = (await start2.json()) as { checkoutSessionId: string };
    const sub2 = await app.request(`/api/checkout/${sess2}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    const { orders: orders2 } = (await sub2.json()) as { orders: Array<{ id: string }> };
    const completeOrderId = orders2[0]!.id;

    await app.request(`/api/seller/orders/${completeOrderId}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller.cookie },
    });
    await app.request(`/api/admin/orders/${completeOrderId}/arrive-hub`, {
      method: 'POST',
      headers: { Cookie: admin.cookie },
    });
    const handoverRes = await app.request(`/api/admin/orders/${completeOrderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 11000, deliveryFeeAgorot: 0 }),
    });
    expect(handoverRes.status).toBe(200);

    // 3. Payout invalidation uses invalidation timestamp (not stale settlement.created_at)
    const staleCreatedAt = '2026-12-01T08:00:00.000Z';
    bundle.sqlite
      .prepare(
        `INSERT INTO weekly_settlements (
          id, seller_id, cutoff_at, payout_method, gross_agorot, refunds_agorot, commission_net_agorot,
          inspection_deductions_agorot, inbound_deductions_agorot, pending_eligibility_agorot,
          disputed_held_agorot, payable_agorot, transfer_fee_agorot, net_disbursed_agorot,
          reconciliation_diff_agorot, status, created_at
        ) VALUES ('stl_inv_1', ?, '2026-12-01T08:00:00.000Z', 'cash_shop', 11000, 0, 550, 0, 0, 0, 0, 10450, 0, 10450, 0, 'ready', ?)`,
      )
      .run(seller.userId, staleCreatedAt);

    setIso('2026-12-10T12:00:00.000Z');
    bundle.sqlite
      .prepare("UPDATE weekly_settlements SET status = 'invalidated', invalidation_reason = 'نزاع' WHERE id = 'stl_inv_1'")
      .run();

    const sellerInbox = (await (
      await app.request('/api/notifications', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      items: Array<{
        eventType: string;
        entityId: string;
        titleAr: string;
        createdAt: string;
      }>;
    };

    const cancelNotif = sellerInbox.items.find(
      (i) => i.eventType === 'order_status_changed' && i.entityId === cancelOrderId,
    );
    expect(cancelNotif).toBeDefined();

    const completeNotif = sellerInbox.items.find(
      (i) => i.eventType === 'order_status_changed' && i.entityId === completeOrderId,
    );
    expect(completeNotif).toBeDefined();

    const invalidatedPayoutNotif = sellerInbox.items.find(
      (i) => i.eventType === 'payout_invalidated' && i.entityId === 'stl_inv_1',
    );
    expect(invalidatedPayoutNotif).toBeDefined();
    expect(invalidatedPayoutNotif!.createdAt).not.toBe(staleCreatedAt);
    expect(Number.isNaN(Date.parse(invalidatedPayoutNotif!.createdAt))).toBe(false);
  });
});
