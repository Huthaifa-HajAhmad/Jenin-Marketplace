import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

async function sampleJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 80, height: 80, channels: 3, background: { r: 41, g: 91, b: 66 } },
  })
    .jpeg()
    .toBuffer();
}

describe('DV-03 Integration: MVP Checks #5, #6, #7, #10 End-to-End & Cash Variance Guard', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupApp(returnWindowHours = 24) {
    let clockMs = new Date('2026-12-01T10:00:00.000Z').getTime();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv03-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));
    const app = createApp({
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: () => new Date(clockMs),
      config: {
        inspectionDecisionHours: 24,
        acceptedOfferCheckoutHours: 12,
        returnWindowHours,
        defaultParcelDeliveryFeeAgorot: 2000,
      },
    });
    handles.push({ bundle, tmpDir });
    return {
      app,
      bundle,
      advanceHours: (h: number) => {
        clockMs += h * 60 * 60 * 1000;
      },
      advanceDays: (d: number) => {
        clockMs += d * 24 * 60 * 60 * 1000;
      },
    };
  }

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  async function verifyUser(app: ReturnType<typeof createApp>, phone: string, aliasName: string) {
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const { devCode } = (await reqRes.json()) as { devCode: string };
    const verRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
    });
    const { user } = (await verRes.json()) as { user: { id: string } };
    return { cookie: extractCookie(verRes), userId: user.id };
  }

  async function createApprovedListing(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    body: Record<string, unknown>,
  ) {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'g.jpg', { type: 'image/jpeg' }));
    const upRes = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: sellerCookie },
      body: form,
    });
    const { photoId } = (await upRes.json()) as { photoId: string };

    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
      body: JSON.stringify({ photoIds: [photoId], ...body }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { listing: { id: string; variants: Array<{ id: string }> } };

    if (body.serviceMode !== 'managed') {
      const modRes = await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ decision: 'approve' }),
      });
      expect(modRes.status).toBe(200);
    }
    return created.listing;
  }

  it('verifies MVP Check #5: managed ₪100 sale pays ₪80 without double fee, and failed self inspection shifts ₪5 to seller', async () => {
    const { app, bundle, advanceHours } = setupApp(24);
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'أم كريم');
    const buyer = await verifyUser(app, '+970599222222', 'ريم');

    // Managed ₪100 listing
    const managed = await createApprovedListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'managed',
      category: 'jackets',
      titleAr: 'جاكيت مُدار ₪100',
      descriptionAr: 'جاكيت ضمن خدمة خلّيها علينا.',
      colorAr: 'بيج',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 50, lengthCm: 65 },
      priceAgorot: 10000,
      estimatedValueAgorot: 10000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
    });

    const intakeRes = await app.request(`/api/admin/managed/${managed.id}/intake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ estimatedValueAgorot: 10000 }),
    });
    expect(intakeRes.status).toBe(200);

    // Self-service listing whose inspection fails with material_mismatch
    const selfItem = await createApprovedListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'shirts',
      titleAr: 'قميص للفحص',
      descriptionAr: 'قميص قياس غير دقيق.',
      colorAr: 'أزرق',
      sizeLabel: 'L',
      sizeType: 'letter',
      condition: 'excellent',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 54, lengthCm: 70 },
      priceAgorot: 6000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
    });

    // Buyer requests inspection on selfItem -> seller confirms -> staff finds material_mismatch
    const inspReq = await app.request(`/api/listings/${selfItem.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ variantId: selfItem.variants[0]!.id }),
    });
    const inspId = ((await inspReq.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${inspId}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller.cookie },
    });
    const repRes = await app.request(`/api/admin/inspections/${inspId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'material_mismatch', reportNotes: 'عرض الصدر 48 وليس 54' }),
    });
    expect(((await repRes.json()) as { inspection: { feePayer: string } }).inspection.feePayer).toBe('seller');

    // Buyer buys the ₪100 managed item
    const chkStart = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: managed.id, variantId: managed.variants[0]!.id, quantity: 1 }],
      }),
    });
    const { checkoutSessionId } = (await chkStart.json()) as { checkoutSessionId: string };
    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    const subJson = (await subRes.json()) as { orders: Array<{ id: string }> };
    const orderId = subJson.orders[0]!.id;

    // Variance guard: mismatched cash rejected with 409
    const badHandover = await app.request(`/api/admin/orders/${orderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 9000, deliveryFeeAgorot: 0 }),
    });
    expect(badHandover.status).toBe(409);

    // Exact ₪100 handover succeeds
    const goodHandover = await app.request(`/api/admin/orders/${orderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(goodHandover.status).toBe(200);

    // Before 24h return window passes, ₪80 managed proceeds are pending; after 25h they become eligible (₪80 - ₪5 failed inspection = ₪75 payable)
    const stmtPending = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as { summary: { pendingEligibilityAgorot: number; inspectionDeductionsAgorot: number; eligiblePayableAgorot: number } };
    expect(stmtPending.summary.pendingEligibilityAgorot).toBe(8000);
    expect(stmtPending.summary.inspectionDeductionsAgorot).toBe(-500);

    advanceHours(25);
    const stmtCleared = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: {
        grossRecordedAgorot: number;
        commissionNetAgorot: number;
        inspectionDeductionsAgorot: number;
        eligiblePayableAgorot: number;
        reconciliationDiffAgorot: number;
      };
    };
    expect(stmtCleared.summary.grossRecordedAgorot).toBe(10000);
    expect(stmtCleared.summary.commissionNetAgorot).toBe(-2000);
    expect(stmtCleared.summary.inspectionDeductionsAgorot).toBe(-500);
    expect(stmtCleared.summary.eligiblePayableAgorot).toBe(7500);
    expect(stmtCleared.summary.reconciliationDiffAgorot).toBe(0);
  });

  it('verifies MVP Check #6: delayed seller in combined order, no surprise fees, and two separate 7-day clocks with reminders', async () => {
    const { app, bundle, advanceDays } = setupApp(24);
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller1 = await verifyUser(app, '+970599111111', 'بائع 1');
    const seller2 = await verifyUser(app, '+970599222222', 'بائع 2');
    const buyer = await verifyUser(app, '+970599333333', 'مشتري');

    const item1 = await createApprovedListing(app, admin.cookie, seller1.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'shirts',
      titleAr: 'قميص بائع 1',
      descriptionAr: 'قميص أبيض.',
      colorAr: 'أبيض',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 50, lengthCm: 68 },
      priceAgorot: 5000,
      fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
      area: 'جنين',
    });
    const item2 = await createApprovedListing(app, admin.cookie, seller2.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'trousers',
      titleAr: 'بنطلون بائع 2',
      descriptionAr: 'بنطلون كحلي.',
      colorAr: 'كحلي',
      sizeLabel: '38',
      sizeType: 'eu',
      condition: 'like_new',
      noKnownDefects: true,
      defects: [],
      measurements: { waistCm: 39, inseamCm: 76 },
      priceAgorot: 7000,
      fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
      area: 'يعبد',
    });

    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'hub_delivery',
        items: [
          { listingId: item1.id, variantId: item1.variants[0]!.id, quantity: 1 },
          { listingId: item2.id, variantId: item2.variants[0]!.id, quantity: 1 },
        ],
      }),
    });
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };
    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ delivery: { town: 'جنين', landmark: 'شارع المدرسة، بجانب المسجد' } }),
    });
    const subJson = (await subRes.json()) as {
      checkoutGroupId: string;
      orders: Array<{ id: string; sellerId: string }>;
    };
    const order1 = subJson.orders.find((o) => o.sellerId === seller1.userId)!;

    // Seller 1 confirms order preparation cleanly before shipping to hub
    const confRes = await app.request(`/api/seller/orders/${order1.id}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller1.cookie },
    });
    expect(confRes.status).toBe(200);

    // Advance 4 days so seller2 is past 72h readyByAt; seller1 arrives at hub -> starts 7-day consolidation clock only
    advanceDays(4);
    const arriveRes = await app.request(`/api/admin/orders/${order1.id}/arrive-hub`, {
      method: 'POST',
      headers: { Cookie: admin.cookie },
    });
    expect(arriveRes.status).toBe(200);
    const arriveJson = (await arriveRes.json()) as {
      group: { status: string; consolidationExpiresAt: string; collectionExpiresAt: string | null };
    };
    expect(arriveJson.group.status).toBe('delayed_buyer_choice');
    expect(arriveJson.group.consolidationExpiresAt).toBeTruthy();
    expect(arriveJson.group.collectionExpiresAt).toBeNull();

    // Unconsented split delivery fails (400, no surprise fee)
    const noConsentRes = await app.request(`/api/orders/groups/${subJson.checkoutGroupId}/delay-choice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ choice: 'split_delivery', consentGiven: false }),
    });
    expect(noConsentRes.status).toBe(400);

    // Buyer cancels delayed seller2 order and starts separate 7-day collection window 1 day later
    advanceDays(1);
    const cancelMissingRes = await app.request(`/api/orders/groups/${subJson.checkoutGroupId}/delay-choice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ choice: 'cancel_missing' }),
    });
    expect(cancelMissingRes.status).toBe(200);
    const afterChoice = (await cancelMissingRes.json()) as {
      group: {
        status: string;
        consolidationExpiresAt: string;
        collectionExpiresAt: string;
        extraShippingConsentAgorot: number;
      };
    };
    expect(afterChoice.group.status).toBe('ready_for_collection');
    expect(afterChoice.group.extraShippingConsentAgorot).toBe(0);
    expect(afterChoice.group.collectionExpiresAt).not.toBe(afterChoice.group.consolidationExpiresAt);

    // Days 3, 5, 6 collection reminders fire accurately. Only a buyer who collects at the shop gets them.
    bundle.sqlite.exec("UPDATE orders SET fulfillment_method='shop_pickup' WHERE status='ready_for_handover'");
    advanceDays(3);
    const r3 = (await (
      await app.request(`/api/admin/orders/groups/${subJson.checkoutGroupId}/check-reminders`, {
        method: 'POST',
        headers: { Cookie: admin.cookie },
      })
    ).json()) as { sentNow: number[] };
    expect(r3.sentNow).toEqual([3]);

    advanceDays(3);
    const r56 = (await (
      await app.request(`/api/admin/orders/groups/${subJson.checkoutGroupId}/check-reminders`, {
        method: 'POST',
        headers: { Cookie: admin.cookie },
      })
    ).json()) as { sentNow: number[]; allSent: number[] };
    expect(r56.sentNow).toEqual([5, 6]);
    expect(r56.allSent).toEqual([3, 5, 6]);
  });

  it('verifies MVP Check #7 & #10 End-to-End: inspection -> handover -> dispute hold -> refund reversal -> weekly reconciliation', async () => {
    const { app, bundle, advanceHours } = setupApp(24);
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'بائعة');
    const buyer = await verifyUser(app, '+970599222222', 'مشتري');

    const itemA = await createApprovedListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'dresses',
      titleAr: 'فستان أ (فحص + تسليم)',
      descriptionAr: 'فستان سهرة.',
      colorAr: 'أحمر',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'worn_once',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 44, waistCm: 36, lengthCm: 135 },
      priceAgorot: 10000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
    });
    const itemB = await createApprovedListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'jackets',
      titleAr: 'جاكيت ب (نزاع + استرداد)',
      descriptionAr: 'جاكيت جينز.',
      colorAr: 'أزرق',
      sizeLabel: 'L',
      sizeType: 'letter',
      condition: 'excellent',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 52, lengthCm: 66 },
      priceAgorot: 10000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
    });

    // MVP #10 end-to-end on itemA: request -> confirm -> match report -> proceed -> submit -> handover
    const reqA = await app.request(`/api/listings/${itemA.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ variantId: itemA.variants[0]!.id }),
    });
    const inspAId = ((await reqA.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${inspAId}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } });
    await app.request(`/api/admin/inspections/${inspAId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'match', reportNotes: 'مطابق' }),
    });
    const decA = (await (
      await app.request(`/api/inspections/${inspAId}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ action: 'proceed_to_checkout', fulfillmentMethod: 'shop_pickup' }),
      })
    ).json()) as { checkoutSessionId: string };
    const subA = (await (
      await app.request(`/api/checkout/${decA.checkoutSessionId}/submit`, {
        method: 'POST',
        headers: { Cookie: buyer.cookie },
      })
    ).json()) as { orders: Array<{ id: string }> };
    const orderAId = subA.orders[0]!.id;

    // Order B normal checkout + submit
    const startB = (await (
      await app.request('/api/checkout/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({
          fulfillmentMethod: 'shop_pickup',
          items: [{ listingId: itemB.id, variantId: itemB.variants[0]!.id, quantity: 1 }],
        }),
      })
    ).json()) as { checkoutSessionId: string };
    const subB = (await (
      await app.request(`/api/checkout/${startB.checkoutSessionId}/submit`, {
        method: 'POST',
        headers: { Cookie: buyer.cookie },
      })
    ).json()) as { orders: Array<{ id: string }> };
    const orderBId = subB.orders[0]!.id;

    // Seller confirms and parcels arrive at hub before handover
    for (const orderId of [orderAId, orderBId]) {
      const conf = await app.request(`/api/seller/orders/${orderId}/confirm`, {
        method: 'POST',
        headers: { Cookie: seller.cookie },
      });
      expect(conf.status).toBe(200);
      const arr = await app.request(`/api/admin/orders/${orderId}/arrive-hub`, {
        method: 'POST',
        headers: { Cookie: admin.cookie },
      });
      expect(arr.status).toBe(200);
    }

    // Handover both orders
    const handA = await app.request(`/api/admin/orders/${orderAId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(handA.status).toBe(200);
    const handB = await app.request(`/api/admin/orders/${orderBId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(handB.status).toBe(200);

    // Advance past 24h return window, then place dispute hold on Order B
    advanceHours(25);
    const dispRes = await app.request(`/api/admin/orders/${orderBId}/dispute-hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'عيب في السحّاب بعد الاستلام' }),
    });
    expect(dispRes.status).toBe(200);

    // Weekly settlement pays ONLY Order A (₪95), holding disputed Order B out
    const runRes = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(runRes.status).toBe(201);
    const { settlement } = (await runRes.json()) as {
      settlement: { id: string; payableAgorot: number; disputedHeldAgorot: number; reconciliationDiffAgorot: number };
    };
    expect(settlement.payableAgorot).toBe(9500);
    expect(settlement.disputedHeldAgorot).toBe(9500);
    expect(settlement.reconciliationDiffAgorot).toBe(0);

    const paidRes = await app.request(`/api/admin/settlements/${settlement.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(paidRes.status).toBe(200);

    // Full refund on disputed Order B reverses its commission completely; net payable = ₪0, diff = 0
    const refundRes = await app.request(`/api/admin/orders/${orderBId}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'استرداد كامل مؤكد' }),
    });
    expect(refundRes.status).toBe(200);

    const finalStmt = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: {
        grossRecordedAgorot: number;
        refundedAgorot: number;
        commissionNetAgorot: number;
        alreadyPaidOutAgorot: number;
        eligiblePayableAgorot: number;
        reconciliationDiffAgorot: number;
      };
    };
    expect(finalStmt.summary.grossRecordedAgorot).toBe(20000);
    expect(finalStmt.summary.refundedAgorot).toBe(-10000);
    expect(finalStmt.summary.commissionNetAgorot).toBe(-500); // Only Order A's ₪5 commission remains!
    expect(finalStmt.summary.alreadyPaidOutAgorot).toBe(-9500);
    expect(finalStmt.summary.eligiblePayableAgorot).toBe(0);
    expect(finalStmt.summary.reconciliationDiffAgorot).toBe(0);
  });
});
