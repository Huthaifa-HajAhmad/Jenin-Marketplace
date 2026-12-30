import { eq } from 'drizzle-orm';
import { expect, it, onTestFinished } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import {
  checkoutSessions,
  inspectionRequests,
  listingPhotos,
  listingVariants,
  listings,
  notificationEvents,
  orders,
  users,
} from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureInvited } from '../../src/server/services/admins';
import { createSession } from '../../src/server/services/auth-service';

function setup(pilotPayments: 'cash_only' | 'cash_and_bank' = 'cash_and_bank') {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = () => new Date('2026-12-20T10:00:00.000Z');
  const app = createApp({
    ...db,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('.'),
    now,
    config: { inviteOnly: true, pilotPayments },
  });
  const mkUser = (id: string, phone: string, role: 'user' | 'staff' | 'admin' = 'user') => {
    const createdAt = now().toISOString();
    db.db.insert(users).values({
      id, role, aliasName: id, phoneE164: phone, phoneVerified: true, isAdultConfirmed: true, createdAt,
    }).run();
    ensureInvited(db.sqlite, id, '', createdAt);
    return `jenin_session=${createSession(db.db, id, now()).rawToken}`;
  };
  const mkListing = (id: string, sellerId: string, opts?: { type?: 'sale' | 'donation'; mod?: 'active' | 'pending_review'; insp?: boolean; neg?: boolean; fulfillment?: string[]; service?: 'self' | 'managed' }) => {
    const createdAt = now().toISOString();
    const type = opts?.type ?? 'sale';
    db.db.insert(listings).values({
      id, sellerId, sellerChannel: 'personal', listingType: type, serviceMode: opts?.service ?? 'self',
      category: 'jackets', titleAr: `قطعة ${id}`, descriptionAr: 'وصف واضح للقطعة',
      colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
      noKnownDefects: true, priceAgorot: type === 'donation' ? 0 : 10000,
      feeRateBps: type === 'donation' ? 0 : 500, expectedFeeAgorot: type === 'donation' ? 0 : 500,
      expectedProceedsAgorot: type === 'donation' ? 0 : 9500, isNegotiable: opts?.neg ?? false,
      isInspected: opts?.insp ?? false, area: 'جنين',
      fulfillmentOptionsJson: JSON.stringify(opts?.fulfillment ?? ['shop_pickup', 'courier_delivery']),
      moderationStatus: opts?.mod ?? 'active', normalizedText: id,
      expiresAt: '2027-01-20T10:00:00.000Z', createdAt, updatedAt: createdAt,
    }).run();
    db.db.insert(listingVariants).values({
      id: `var_${id}`, listingId: id, sizeLabel: 'M', colorAr: 'أسود', physicalStock: 1,
      isInspected: opts?.insp ?? false, createdAt,
    }).run();
    if (type !== 'donation') {
      db.db.insert(listingPhotos).values({
        id: `ph_${id}`, uploaderId: sellerId, listingId: id, displayKey: `${id}.webp`, thumbKey: `${id}-t.webp`,
        width: 800, height: 1000, sortOrder: 0, createdAt,
      }).run();
    }
  };
  const call = (method: string, url: string, cookie: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { app, db, mkUser, mkListing, call, now };
}

it('Wave 3: allows managed listing intake without upfront photos or cm measurements while self listings still require them', async () => {
  const { mkUser, call } = setup();
  const sellerCookie = mkUser('sel', '+970599100001');
  const base = {
    sellerChannel: 'personal', editorMode: 'simple', listingType: 'sale',
    category: 'jackets', titleAr: 'معطف شتوي', descriptionAr: 'معطف نظيف جدا',
    colorAr: 'أسود', sizeLabel: 'M', sizeType: 'letter', condition: 'like_new',
    noKnownDefects: true, defects: [], measurements: {}, priceAgorot: 9000,
    fulfillmentOptions: ['shop_pickup'], area: 'جنين', photoIds: [],
  };
  const managed = await call('POST', '/api/seller/listings', sellerCookie, { ...base, serviceMode: 'managed', estimatedValueAgorot: 9000 });
  expect(managed.status).toBe(201);
  const self = await call('POST', '/api/seller/listings', sellerCookie, { ...base, serviceMode: 'self' });
  expect(self.status).toBe(400);
});

it('Wave 3: saves merchant rejection note, edits defects/measurements clearing inspection, and saves bank details', async () => {
  const { db, mkUser, mkListing, call } = setup('cash_and_bank');
  const adminCookie = mkUser('adm', '+970599100010', 'admin');
  const sellerCookie = mkUser('sel', '+970599100011');
  mkListing('lst_insp', 'sel', { insp: true });

  await call('POST', '/api/auth/merchant-application', sellerCookie, {
    shopName: 'بوتيك النور', area: 'جنين', proofNote: 'محل ملابس وسط المدينة',
  });
  const dec = await call('POST', '/api/admin/merchants/sel/decision', adminCookie, {
    decision: 'reject', note: 'أرفق صورة للواجهة',
  });
  expect(dec.status).toBe(200);
  const me = await (await call('GET', '/api/auth/me', sellerCookie)).json() as { user: { merchantDecisionNote?: string | null } };
  expect(me.user.merchantDecisionNote).toBe('أرفق صورة للواجهة');
  const merchNotifs = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all();
  expect(merchNotifs.some((n) => n.actionPath === '/my-listings?applyMerchant=1')).toBe(true);

  // Editing defects/measurements clears isInspected
  const upd = await call('PATCH', '/api/seller/listings/lst_insp', sellerCookie, {
    noKnownDefects: false, defects: ['stain'], measurements: { chestWidthCm: 54, lengthCm: 70 },
  });
  expect(upd.status).toBe(200);
  expect(db.db.select().from(listings).where(eq(listings.id, 'lst_insp')).get()?.isInspected).toBe(false);

  // Bank transfer details persisted
  const pm = await call('POST', '/api/seller/payout-method', sellerCookie, {
    payoutMethod: 'bank_transfer', bankName: 'بنك فلسطين', bankIban: 'PS92PALS000000000123456789012', bankHolderName: 'سارة علي',
  });
  expect(pm.status).toBe(200);
  const st = await (await call('GET', '/api/seller/statement', sellerCookie)).json() as {
    bankName?: string | null; bankIban?: string | null; bankHolderName?: string | null;
  };
  expect(st).toMatchObject({ bankName: 'بنك فلسطين', bankIban: 'PS92PALS000000000123456789012', bankHolderName: 'سارة علي' });
});

it('Wave 3 (OE-03): maps pending_review donations and keeps delivery address/phone private from donor while exposing to staff', async () => {
  const { db, mkUser, mkListing, call } = setup();
  const staffCookie = mkUser('stf', '+970599100020', 'staff');
  const donorCookie = mkUser('don', '+970599100021');
  const reqCookie = mkUser('req', '+970599100022');
  mkListing('don_p', 'don', { type: 'donation', mod: 'pending_review' });
  mkListing('don_a', 'don', { type: 'donation', mod: 'active' });

  const mineBefore = await (await call('GET', '/api/donations/mine', donorCookie)).json() as {
    myDonationListings: Array<{ id: string; reservationState: string }>;
  };
  expect(mineBefore.myDonationListings.find((d) => d.id === 'don_p')?.reservationState).toBe('pending_review');

  // Missing landmark/phone rejected on delivery donation request
  const bad = await call('POST', '/api/donations/listings/don_a/requests', reqCookie, {
    fulfillmentMethod: 'recipient_paid_delivery', deliveryArea: 'جنين',
  });
  expect(bad.status).toBe(400);

  const ok = await call('POST', '/api/donations/listings/don_a/requests', reqCookie, {
    fulfillmentMethod: 'recipient_paid_delivery', deliveryArea: 'قباطية',
    deliveryLandmark: 'قرب المسجد الكبير', deliveryPhone: '0599123456',
  });
  expect(ok.status).toBe(201);
  const { request } = await ok.json() as { request: { id: string } };
  await call('POST', `/api/donations/requests/${request.id}/select`, donorCookie, {});

  // Donor MUST NOT see private landmark/phone
  const donorMine = await (await call('GET', '/api/donations/mine', donorCookie)).json() as {
    myDonationListings: Array<{ id: string; requests: Array<{ deliveryLandmark?: string; deliveryPhone?: string; deliveryArea?: string }> }>;
  };
  const dReq = donorMine.myDonationListings.find((d) => d.id === 'don_a')?.requests[0];
  expect(dReq?.deliveryArea).toBe('قباطية');
  expect(dReq?.deliveryLandmark).toBeUndefined();
  expect(dReq?.deliveryPhone).toBeUndefined();

  // Requester & staff see landmark/phone
  const reqMine = await (await call('GET', '/api/donations/mine', reqCookie)).json() as {
    myRequests: Array<{ deliveryLandmark?: string; deliveryPhone?: string }>;
  };
  expect(reqMine.myRequests[0]).toMatchObject({ deliveryLandmark: 'قرب المسجد الكبير', deliveryPhone: '+970599123456' });
  const staffDel = await (await call('GET', '/api/admin/donations/deliveries', staffCookie)).json() as {
    items: Array<{ id: string; deliveryLandmark: string; deliveryPhone: string }>;
  };
  expect(staffDel.items[0]).toMatchObject({ id: request.id, deliveryLandmark: 'قرب المسجد الكبير', deliveryPhone: '+970599123456' });
  expect(db).toBeDefined();
});

it('Wave 4: emits lifecycle notifications without self-notification for moderation, offers, inspections, and dispute replies', async () => {
  const { db, mkUser, mkListing, call, now } = setup();
  const adminCookie = mkUser('adm', '+970599100030', 'admin');
  const sellerCookie = mkUser('sel', '+970599100031');
  const buyerCookie = mkUser('buy', '+970599100032');
  mkListing('l_mod', 'sel', { mod: 'pending_review' });
  mkListing('l_off', 'sel', { neg: true });
  mkListing('l_ins', 'sel');

  await call('POST', '/api/admin/moderation/listings/l_mod/decision', adminCookie, { decision: 'approve' });
  const offerRes = await call('POST', '/api/listings/l_off/offers', buyerCookie, { variantId: 'var_l_off', offeredPriceAgorot: 8000 });
  const { offer } = await offerRes.json() as { offer: { id: string } };
  await call('POST', `/api/offers/${offer.id}/respond`, sellerCookie, { action: 'counter', counterPriceAgorot: 9000 });

  const inspRes = await call('POST', '/api/listings/l_ins/inspections/request', buyerCookie, { variantId: 'var_l_ins' });
  const { inspection } = await inspRes.json() as { inspection: { id: string } };
  await call('POST', `/api/seller/inspections/${inspection.id}/confirm`, sellerCookie);
  await call('POST', `/api/admin/inspections/${inspection.id}/report`, adminCookie, { finding: 'material_mismatch', reportNotes: 'اختلاف واضح' });

  // Dispute reply must notify opener, NOT self-notify responder
  const createdAt = now().toISOString();
  db.db.insert(checkoutSessions).values({
    id: 'chk_d1', buyerId: 'buy', fulfillmentMethod: 'shop_pickup', status: 'submitted',
    itemsSnapshotJson: '[]', expiresAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(orders).values({
    id: 'ord_d1', checkoutGroupId: 'grp_d1', checkoutSessionId: 'chk_d1', buyerId: 'buy', sellerId: 'sel',
    sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
    status: 'completed', custodyStatus: 'handed_over', paymentStatus: 'collected',
    subtotalAgorot: 10000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
    commissionRateBps: 500, commissionAgorot: 500, sellerProceedsAgorot: 9500, inboundCostAgorot: 0,
    returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
    confirmByAt: createdAt, readyByAt: createdAt, handedOverAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  const dispRes = await call('POST', '/api/disputes', buyerCookie, {
    orderId: 'ord_d1', reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'يوجد عيب واضح غير مذكور',
  });
  expect(dispRes.status).toBe(201);
  const { dispute } = await dispRes.json() as { dispute: { id: string } };
  const disputeId = dispute.id;
  const beforeReply = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all().length;
  await call('POST', `/api/disputes/${disputeId}/responses`, sellerCookie, { kind: 'response', bodyAr: 'سأراجع الصور اليوم' });
  const afterReplySeller = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all().length;
  expect(afterReplySeller).toBe(beforeReply); // no self-notification!

  const selNotifs = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all();
  const buyNotifs = db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'buy')).all();
  expect(selNotifs.map((n) => `${n.eventType}:${n.actionPath}`).sort()).toEqual([
    `dispute_opened:/disputes?disputeId=${disputeId}`,
    `listing_moderated:/items/l_mod`,
    `offer_update:/my-listings?offerId=${offer.id}`,
    `inspection_update:/my-listings?inspectionId=${inspection.id}`,
    `inspection_update:/my-listings?listingId=l_ins`,
    'order_created:/my-listings?orderId=ord_d1',
  ].sort());
  expect(buyNotifs.map((n) => `${n.eventType}:${n.actionPath}`).sort()).toEqual([
    `dispute_updated:/disputes?disputeId=${disputeId}`,
    `inspection_update:/orders?inspectionId=${inspection.id}`,
    `inspection_update:/orders?inspectionId=${inspection.id}`,
    `offer_update:/orders?offerId=${offer.id}`,
    'order_created:/orders?orderId=ord_d1',
  ].sort());
  expect(db.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, inspection.id)).get()?.finding).toBe('material_mismatch');
});

it('Stage 2 review fixes: validates bank details, blocks unsafe evidence URLs, deduplicates moderation & merchant decisions, clears rejection note, and requires complete managed intake', async () => {
  const { db, mkUser, mkListing, call, now } = setup('cash_and_bank');
  const adminCookie = mkUser('adm', '+970599100040', 'admin');
  const sellerCookie = mkUser('sel', '+970599100041');
  const buyerCookie = mkUser('buy', '+970599100042');
  const createdAt = now().toISOString();

  // H2: Bank payout validation
  expect((await call('POST', '/api/seller/payout-method', sellerCookie, { payoutMethod: 'bank_transfer' })).status).toBe(400);
  expect((await call('POST', '/api/seller/payout-method', sellerCookie, {
    payoutMethod: 'bank_transfer', bankName: ' ', bankIban: '---...---', bankHolderName: null,
  })).status).toBe(400);
  expect((await call('POST', '/api/seller/payout-method', sellerCookie, {
    payoutMethod: 'bank_transfer', bankName: 'بنك فلسطين', bankIban: 'PS92PALS000000000123456789012', bankHolderName: 'سارة علي',
  })).status).toBe(200);
  expect((await call('POST', '/api/seller/payout-method', sellerCookie, { payoutMethod: 'cash_shop' })).status).toBe(200);
  const restored = await call('POST', '/api/seller/payout-method', sellerCookie, { payoutMethod: 'bank_transfer' });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toMatchObject({ bankName: 'بنك فلسطين', bankIban: 'PS92PALS000000000123456789012', bankHolderName: 'سارة علي' });

  // M3: Unsafe evidence URLs rejected on create and response
  db.db.insert(checkoutSessions).values({
    id: 'chk_ev', buyerId: 'buy', fulfillmentMethod: 'shop_pickup', status: 'submitted',
    itemsSnapshotJson: '[]', expiresAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  db.db.insert(orders).values({
    id: 'ord_ev', checkoutGroupId: 'grp_ev', checkoutSessionId: 'chk_ev', buyerId: 'buy', sellerId: 'sel',
    sellerChannel: 'personal', serviceMode: 'self', fulfillmentMethod: 'shop_pickup',
    status: 'completed', custodyStatus: 'handed_over', paymentStatus: 'collected',
    subtotalAgorot: 10000, quotedDeliveryFeeAgorot: 0, deliveryFeeAgorot: 0,
    commissionRateBps: 500, commissionAgorot: 500, sellerProceedsAgorot: 9500, inboundCostAgorot: 0,
    returnPolicyCode: 'individual_discretion', returnWindowHours: 24, isDisputed: false,
    confirmByAt: createdAt, readyByAt: createdAt, handedOverAt: createdAt, createdAt, updatedAt: createdAt,
  }).run();
  expect((await call('POST', '/api/disputes', buyerCookie, {
    orderId: 'ord_ev', reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'يوجد عيب واضح غير مذكور',
    evidence: [{ kind: 'photo_url', labelAr: 'صورة', value: 'javascript:alert(1)' }],
  })).status).toBe(400);
  expect((await call('POST', '/api/disputes', buyerCookie, {
    orderId: 'ord_ev', reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'يوجد عيب واضح غير مذكور',
    evidence: [{ kind: 'photo_url', labelAr: 'صورة', value: 'data:text/html,<h1>x</h1>' }],
  })).status).toBe(400);
  const goodDisp = await call('POST', '/api/disputes', buyerCookie, {
    orderId: 'ord_ev', reason: 'undisclosed_defect', requestedRemedy: 'full_refund', detailsAr: 'يوجد عيب واضح غير مذكور',
    evidence: [{ kind: 'photo_url', labelAr: 'صورة', value: '/uploads/ev1.webp' }],
  });
  expect(goodDisp.status).toBe(201);
  const { dispute } = await goodDisp.json() as { dispute: { id: string } };
  expect((await call('POST', `/api/disputes/${dispute.id}/responses`, sellerCookie, {
    kind: 'evidence', bodyAr: 'رد مع رابط غير آمن', evidence: [{ kind: 'photo_url', labelAr: 'ملف', value: 'data:text/plain,abc' }],
  })).status).toBe(400);
  expect((await call('POST', `/api/disputes/${dispute.id}/responses`, sellerCookie, {
    kind: 'evidence', bodyAr: 'رد مع رابط آمن', evidence: [{ kind: 'photo_url', labelAr: 'صورة رد', value: 'https://example.com/ev2.jpg' }],
  })).status).toBe(201);

  // M4 + L8: Merchant reapplication clears note, repeated decisions return 409, no self-notify
  await call('POST', '/api/auth/merchant-application', sellerCookie, {
    shopName: 'محل سلمى', area: 'جنين', proofNote: 'محل ملابس وسط المدينة',
  });
  expect((await call('POST', '/api/admin/merchants/sel/decision', adminCookie, { decision: 'reject', note: 'صورة غير واضحة' })).status).toBe(200);
  expect((await call('POST', '/api/admin/merchants/sel/decision', adminCookie, { decision: 'reject', note: 'مكرر' })).status).toBe(409);
  expect(db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all()
    .filter((n) => n.eventType === 'merchant_decision')).toHaveLength(1);
  expect((await call('POST', '/api/auth/merchant-application', sellerCookie, {
    shopName: 'محل سلمى المحدّث', area: 'جنين', proofNote: 'صورة جديدة أوضح',
  })).status).toBe(200);
  const meAfterReapply = await (await call('GET', '/api/auth/me', sellerCookie)).json() as { user: { merchantDecisionNote?: string | null } };
  expect(meAfterReapply.user.merchantDecisionNote).toBeNull();
  expect((await call('POST', '/api/auth/merchant-application', adminCookie, {
    shopName: 'محل المدير', area: 'جنين', proofNote: 'توثيق حساب المدير',
  })).status).toBe(200);
  expect((await call('POST', '/api/admin/merchants/adm/decision', adminCookie, { decision: 'approve' })).status).toBe(200);
  expect(db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'adm')).all()
    .filter((n) => n.eventType === 'merchant_decision')).toHaveLength(0);

  // M4: Repeated listing moderation decision does not duplicate notifications
  mkListing('l_dup', 'sel', { mod: 'pending_review' });
  expect((await call('POST', '/api/admin/moderation/listings/l_dup/decision', adminCookie, { decision: 'approve' })).status).toBe(200);
  expect((await call('POST', '/api/admin/moderation/listings/l_dup/decision', adminCookie, { decision: 'approve' })).status).toBe(200);
  expect(db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all()
    .filter((n) => n.eventType === 'listing_moderated' && n.entityId === 'l_dup')).toHaveLength(1);

  // M5: Managed intake refuses incomplete listing, succeeds with staff photo + cm measurements, no dup/self notify
  const mgCreate = await call('POST', '/api/seller/listings', sellerCookie, {
    sellerChannel: 'personal', editorMode: 'simple', listingType: 'sale', serviceMode: 'managed',
    category: 'jackets', titleAr: 'معطف للمعاينة', descriptionAr: 'معطف بحالة ممتازة',
    colorAr: 'بني', sizeLabel: 'L', sizeType: 'letter', condition: 'like_new',
    noKnownDefects: true, defects: [], measurements: {}, priceAgorot: 12000, estimatedValueAgorot: 12000,
    fulfillmentOptions: ['shop_pickup'], area: 'جنين', photoIds: [],
  });
  expect(mgCreate.status).toBe(201);
  const { listing: mgListing } = await mgCreate.json() as { listing: { id: string } };
  expect((await call('POST', `/api/admin/managed/${mgListing.id}/intake`, adminCookie, {})).status).toBe(400);
  db.db.insert(listingPhotos).values({
    id: 'ph_staff_mg', uploaderId: 'adm', listingId: null, displayKey: 'staff-mg.webp', thumbKey: 'staff-mg-t.webp',
    width: 800, height: 1000, sortOrder: 0, createdAt,
  }).run();
  const mgDone = await call('POST', `/api/admin/managed/${mgListing.id}/intake`, adminCookie, {
    photoIds: ['ph_staff_mg'], measurements: { chestWidthCm: 54, lengthCm: 70 },
  });
  expect(mgDone.status).toBe(200);
  expect((await call('POST', `/api/admin/managed/${mgListing.id}/intake`, adminCookie, {})).status).toBe(200);
  expect(db.db.select().from(listingPhotos).where(eq(listingPhotos.id, 'ph_staff_mg')).get()?.listingId).toBe(mgListing.id);
  expect(db.db.select().from(notificationEvents).where(eq(notificationEvents.recipientUserId, 'sel')).all()
    .filter((n) => n.eventType === 'listing_moderated' && n.entityId === mgListing.id)).toHaveLength(1);
});
