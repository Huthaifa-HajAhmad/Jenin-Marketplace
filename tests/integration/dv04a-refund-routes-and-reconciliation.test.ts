import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SimulatedCashCollectionAdapter,
  type CashCollectionProvider,
} from '../../src/server/adapters/cash-collection';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { disputeHolds, ledgerEntries, orders, refundAllocations, users, weeklySettlements } from '../../src/server/db/schema';
import { createApp, type AppDependencies } from '../../src/server/http/app';
import { releaseOrderDisputeHold } from '../../src/server/services/settlement-service';

describe('DV-04A refund accounting, dispute release & post-payout recovery integration', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  function createSpyCashProvider() {
    const inner = new SimulatedCashCollectionAdapter();
    const counts = { collect: 0, payout: 0, refund: 0 };
    const provider: CashCollectionProvider = {
      async recordCollection(params) {
        counts.collect += 1;
        return inner.recordCollection(params);
      },
      async recordSellerPayout(params) {
        counts.payout += 1;
        return inner.recordSellerPayout(params);
      },
      async recordBuyerRefund() {
        counts.refund += 1;
        return inner.recordBuyerRefund();
      },
    };
    return { provider, counts };
  }

  function setupHarness() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv04a-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));
    handles.push({ bundle, tmpDir });

    let currentMs = Date.parse('2026-12-18T10:00:00.000Z');
    const now = () => new Date(currentMs);
    const advanceHours = (h: number) => {
      currentMs += h * 60 * 60 * 1000;
    };

    const { provider, counts } = createSpyCashProvider();
    const deps: AppDependencies = {
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      cashProvider: provider,
      now,
      config: {
        defaultBankTransferFeeAgorot: 500,
      },
    };

    const app = createApp(deps);

    return { app, bundle, deps, provider, counts, now, advanceHours };
  }

  async function sampleJpeg() {
    return sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 60, g: 90, b: 120 } },
    })
      .jpeg()
      .toBuffer();
  }

  function cookieFrom(res: Response) {
    return res.headers.get('set-cookie')!.split(';')[0]!;
  }

  async function verifyUser(app: ReturnType<typeof createApp>, phone: string, aliasName: string) {
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    expect(reqRes.status).toBe(200);
    const { devCode } = (await reqRes.json()) as { devCode: string };

    const verRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        code: devCode,
        aliasName,
        area: 'جنين',
        isAdultConfirmed: true,
      }),
    });
    expect(verRes.status).toBe(200);
    const { user } = (await verRes.json()) as { user: { id: string } };
    return { cookie: cookieFrom(verRes), userId: user.id };
  }

  async function createApprovedListing(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    overrides: Record<string, unknown> = {},
  ) {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'g.jpg', { type: 'image/jpeg' }));
    const upRes = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: sellerCookie },
      body: form,
    });
    expect(upRes.status).toBe(201);
    const { photoId } = (await upRes.json()) as { photoId: string };

    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'معطف شتوي صوف',
        descriptionAr: 'معطف دافئ بحالة ممتازة جداً.',
        colorAr: 'رمادي',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 54, lengthCm: 70 },
        priceAgorot: 10000,
        fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
        area: 'جنين',
        photoIds: [photoId],
        ...overrides,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      listing: {
        id: string;
        variants: Array<{ id: string; sizeLabel: string; physicalStock: number }>;
      };
    };

    const modRes = await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(modRes.status).toBe(200);
    return created.listing;
  }

  async function completeOrder(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    buyerCookie: string,
    items: Array<{ listingId: string; variantId: string; quantity: number }>,
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier' = 'shop_pickup',
  ) {
    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerCookie },
      body: JSON.stringify({ fulfillmentMethod, items }),
    });
    expect(startRes.status).toBe(201);
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };

    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerCookie },
      body: JSON.stringify({ delivery: { town: 'جنين', landmark: 'شارع المدرسة، بجانب المسجد' } }),
    });
    expect(subRes.status).toBe(201);
    const { orders: createdOrders } = (await subRes.json()) as {
      orders: Array<{ id: string; subtotalAgorot: number; quotedDeliveryFeeAgorot: number }>;
    };
    const ord = createdOrders[0]!;

    expect(
      (await app.request(`/api/seller/orders/${ord.id}/confirm`, { method: 'POST', headers: { Cookie: sellerCookie } }))
        .status,
    ).toBe(200);
    expect(
      (fulfillmentMethod === 'direct_courier'
        ? await app.request(`/api/seller/orders/${ord.id}/ready-for-courier`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: sellerCookie }, body: JSON.stringify({}) })
        : await app.request(`/api/admin/orders/${ord.id}/arrive-hub`, { method: 'POST', headers: { Cookie: adminCookie } }))
        .status,
    ).toBe(200);

    const handoverRes = await app.request(`/api/admin/orders/${ord.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        custodian: fulfillmentMethod === 'shop_pickup' ? 'shop' : 'courier',
        actualCollectedAgorot: ord.subtotalAgorot + ord.quotedDeliveryFeeAgorot,
        deliveryFeeAgorot: ord.quotedDeliveryFeeAgorot,
      }),
    });
    expect(handoverRes.status).toBe(200);
    return ord;
  }

  it('supports partial cash refund, proportional commission reversal, remaining full cash refund, and zero reconciliation diff', async () => {
    const { app, bundle, counts, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'أم رامي');
    const buyer = await verifyUser(app, '+970599222222', 'طارق');

    const listing = await createApprovedListing(app, admin.cookie, seller.cookie, {
      priceAgorot: 10000,
      variants: [{ sizeLabel: 'L', colorAr: 'رمادي', physicalStock: 3 }],
    });

    // Order of qty=2 (subtotal 20000, commission 1000, delivery 2000, collected 22000)
    const ord = await completeOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      [{ listingId: listing.id, variantId: listing.variants[0]!.id, quantity: 2 }],
      'direct_courier',
    );

    advanceHours(25);

    // Prepare a weekly settlement first (payable = 19000)
    const run1 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run1.status).toBe(201);
    const stl1 = ((await run1.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl1.payableAgorot).toBe(19000);

    // Inspect refund summary via GET /api/admin/orders/:id/refunds
    const summaryRes = await app.request(`/api/admin/orders/${ord.id}/refunds`, {
      headers: { Cookie: admin.cookie },
    });
    expect(summaryRes.status).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      remainingPrincipalAgorot: number;
      remainingDeliveryAgorot: number;
      remainingCommissionAgorot: number;
      items: Array<{ orderItemId: string; remainingQty: number }>;
    };
    expect(summaryJson.remainingPrincipalAgorot).toBe(20000);
    expect(summaryJson.remainingDeliveryAgorot).toBe(2000);
    expect(summaryJson.remainingCommissionAgorot).toBe(1000);
    const orderItemId = summaryJson.items[0]!.orderItemId;

    // Reject mismatched actualRefundedAgorot on partial refund (409)
    const badPartial = await app.request(`/api/admin/orders/${ord.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'تلف بسيط في قطعة واحدة',
        items: [{ orderItemId, refundedQty: 1, principalAgorot: 8000 }],
        actualRefundedAgorot: 7500,
      }),
    });
    expect(badPartial.status).toBe(409);

    // Execute idempotent partial refund of 8000 principal (40% -> 400 commission reversal)
    const partial1 = await app.request(`/api/admin/orders/${ord.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'تعويض جزئي عن عيب غير مذكور',
        items: [{ orderItemId, refundedQty: 1, principalAgorot: 8000 }],
        actualRefundedAgorot: 8000,
        idempotencyKey: 'idem-partial-1',
      }),
    });
    expect(partial1.status).toBe(200);
    const partial1Json = (await partial1.json()) as {
      paymentStatus: string;
      refundedAgorot: number;
      principalReversedAgorot: number;
      commissionReversedAgorot: number;
      remainingRefundableAgorot: number;
    };
    expect(partial1Json.paymentStatus).toBe('partially_refunded');
    expect(partial1Json.refundedAgorot).toBe(8000);
    expect(partial1Json.principalReversedAgorot).toBe(8000);
    expect(partial1Json.commissionReversedAgorot).toBe(400);
    expect(partial1Json.remainingRefundableAgorot).toBe(14000);

    // Replay same idempotencyKey -> cached, cashProvider not called again
    const partial1Replay = await app.request(`/api/admin/orders/${ord.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'تعويض جزئي عن عيب غير مذكور',
        items: [{ orderItemId, refundedQty: 1, principalAgorot: 8000 }],
        actualRefundedAgorot: 8000,
        idempotencyKey: 'idem-partial-1',
      }),
    });
    expect(partial1Replay.status).toBe(200);
    expect(counts.refund).toBe(1);

    // Prior unpaid ready settlement was invalidated by partial refund
    const stl1Row = bundle.db.select().from(weeklySettlements).where(eq(weeklySettlements.id, stl1.id)).get()!;
    expect(stl1Row.status).toBe('invalidated');

    // Seller statement shows net payable = 19000 - (8000 - 400) = 11400, reconciliationDiff = 0
    // Partial refund MUST record partial_refund_gross_reversal and partial_refund_commission_reversal
    const partialLedgerRows = bundle.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.orderId, ord.id))
      .all();
    expect(partialLedgerRows.some((e) => e.entryType === ('partial_refund_gross_reversal' as string) && e.amountAgorot === -8000)).toBe(true);
    expect(partialLedgerRows.some((e) => e.entryType === ('partial_refund_commission_reversal' as string) && e.amountAgorot === 400)).toBe(true);

    const stmtMid = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; refundedAgorot: number; commissionNetAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(stmtMid.summary.refundedAgorot).toBe(-8000);
    expect(stmtMid.summary.commissionNetAgorot).toBe(-600);
    expect(stmtMid.summary.eligiblePayableAgorot).toBe(11400);
    expect(stmtMid.summary.reconciliationDiffAgorot).toBe(0);
    expect(stmtMid.reconciliationIssues).toEqual([]);

    // Now execute remaining full refund via existing POST /api/admin/orders/:id/full-refund (remaining cash = 12000 principal + 2000 delivery = 14000)
    const remFull = await app.request(`/api/admin/orders/${ord.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'إرجاع القطعة المتبقية بالكامل',
        actualRefundedAgorot: 14000,
        idempotencyKey: 'idem-rem-full-1',
      }),
    });
    expect(remFull.status).toBe(200);
    expect(counts.refund).toBe(2);

    const ordAfter = bundle.db.select().from(orders).where(eq(orders.id, ord.id)).get()!;
    expect(ordAfter.paymentStatus).toBe('refunded');
    expect(ordAfter.custodyStatus).toBe('refunded');

    const allocs = bundle.db.select().from(refundAllocations).where(eq(refundAllocations.orderId, ord.id)).all();
    expect(allocs).toHaveLength(2);
    expect(allocs.reduce((s, a) => s + a.principalAgorot, 0)).toBe(20000);
    expect(allocs.reduce((s, a) => s + a.deliveryRefundAgorot, 0)).toBe(2000);
    expect(allocs.reduce((s, a) => s + a.commissionReversedAgorot, 0)).toBe(1000);

    // Statement nets to 0 with 0 reconciliation issues
    const stmtEnd = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(stmtEnd.summary.eligiblePayableAgorot).toBe(0);
    expect(stmtEnd.summary.recoverableFromSellerAgorot).toBe(0);
    expect(stmtEnd.summary.reconciliationDiffAgorot).toBe(0);
    expect(stmtEnd.reconciliationIssues).toEqual([]);
  });

  it('recovers post-payout partial and full refund balances against future seller earnings with exact settlement math', async () => {
    const { app, bundle, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'خالد');
    const buyer = await verifyUser(app, '+970599222222', 'منى');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 1', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 2', priceAgorot: 5000 });
    const l3 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 3', priceAgorot: 10000 });

    // Complete Order 1 (10000 gross, -500 comm, 9500 net) and pay out weekly settlement
    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run1 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run1.status).toBe(201);
    const stl1 = ((await run1.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl1.payableAgorot).toBe(9500);

    const pay1 = await app.request(`/api/admin/settlements/${stl1.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(pay1.status).toBe(200);

    // Post-payout partial refund of 6000 on Order 1 (-6000 principal, +300 comm = -5700 net -> recoverable 5700)
    const partialRes = await app.request(`/api/admin/orders/${ord1.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'استرداد جزئي بعد الصرف',
        principalAgorot: 6000,
        actualRefundedAgorot: 6000,
      }),
    });
    expect(partialRes.status).toBe(200);

    const stmt1 = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
    };
    expect(stmt1.summary.eligiblePayableAgorot).toBe(0);
    expect(stmt1.summary.recoverableFromSellerAgorot).toBe(5700);
    expect(stmt1.summary.reconciliationDiffAgorot).toBe(0);

    // Future Order 2 (5000 gross, -250 comm = +4750 net) partially offsets recoverable balance (5700 - 4750 = 950 left)
    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const stmt2 = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
    };
    expect(stmt2.summary.eligiblePayableAgorot).toBe(0);
    expect(stmt2.summary.recoverableFromSellerAgorot).toBe(950);
    expect(stmt2.summary.reconciliationDiffAgorot).toBe(0);

    // Cannot run weekly settlement while seller still owes 950
    const blockedRun = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(blockedRun.status).toBe(409);

    // Future Order 3 (10000 gross, -500 comm = +9500 net) clears remaining 950 debt -> payable = 8550
    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l3.id, variantId: l3.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run2 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run2.status).toBe(201);
    const stl2 = ((await run2.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl2.payableAgorot).toBe(8550);

    const pay2 = await app.request(`/api/admin/settlements/${stl2.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(pay2.status).toBe(200);

    const stmt3 = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(stmt3.summary.eligiblePayableAgorot).toBe(0);
    expect(stmt3.summary.recoverableFromSellerAgorot).toBe(0);
    expect(stmt3.summary.reconciliationDiffAgorot).toBe(0);
    expect(stmt3.reconciliationIssues).toEqual([]);
  });

  it('releases dispute holds cleanly for non-refund resolution via releaseOrderDisputeHold and HTTP route', async () => {
    const { app, bundle, now, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'سارة');
    const buyer = await verifyUser(app, '+970599222222', 'أحمد');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قميص كتان', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطال جينز', priceAgorot: 10000 });

    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);
    const ord2 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    // Place dispute holds on both orders
    expect(
      (
        await app.request(`/api/admin/orders/${ord1.id}/dispute-hold`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
          body: JSON.stringify({ reason: 'فحص شكوى مشتري' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(`/api/admin/orders/${ord2.id}/dispute-hold`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
          body: JSON.stringify({ reason: 'فحص شكوى ثانية' }),
        })
      ).status,
    ).toBe(200);

    // Release ord1 directly via exported releaseOrderDisputeHold(deps, orderId)
    const directRelease = releaseOrderDisputeHold(
      { db: bundle.db, sqlite: bundle.sqlite, now },
      ord1.id,
    );
    expect(directRelease.ok).toBe(true);
    if (!directRelease.ok) return;
    expect(directRelease.isDisputed).toBe(false);
    expect(directRelease.releasedAmountAgorot).toBe(9500);

    // Repeating release on already-released order returns 409
    const duplicateRelease = releaseOrderDisputeHold(
      { db: bundle.db, sqlite: bundle.sqlite, now },
      ord1.id,
    );
    expect(duplicateRelease.ok).toBe(false);
    if (!duplicateRelease.ok) {
      expect(duplicateRelease.status).toBe(409);
    }

    // Release ord2 via HTTP route POST /api/admin/orders/:id/dispute-hold/release
    const httpRelease = await app.request(`/api/admin/orders/${ord2.id}/dispute-hold/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'رفض الشكوى لثبوت مطابقة الوصف' }),
    });
    expect(httpRelease.status).toBe(200);

    const holds = bundle.db.select().from(disputeHolds).all();
    expect(holds.every((h) => h.status === 'released' && h.releasedAt)).toBe(true);

    // Both orders are now fully settleable (19000) with 0 reconciliation diff
    const runRes = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(runRes.status).toBe(201);
    const stl = ((await runRes.json()) as { settlement: { payableAgorot: number } }).settlement;
    expect(stl.payableAgorot).toBe(19000);
  });

  it('handles dispute holds combined with partial refunds (release, keep-held adjustment, and post-partial hold)', async () => {
    const { app, bundle, now, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'لينا');
    const buyer = await verifyUser(app, '+970599222222', 'زياد');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'فستان سهرة', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'سترة جلد', priceAgorot: 10000 });

    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);
    const ord2 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    // Case 1: Dispute hold on ord1 (9500 held), then partial refund of 4000 with releaseDisputeHold=false
    // Remaining hold should adjust to 5700 (no double deduction), then releaseOrderDisputeHold restores 5700
    expect(
      (
        await app.request(`/api/admin/orders/${ord1.id}/dispute-hold`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
          body: JSON.stringify({ reason: 'نزاع قيد المراجعة' }),
        })
      ).status,
    ).toBe(200);

    const partialKeepHold = await app.request(`/api/admin/orders/${ord1.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'استرداد جزئي أولي مع إبقاء التعليق',
        principalAgorot: 4000,
        actualRefundedAgorot: 4000,
        releaseDisputeHold: false,
      }),
    });
    expect(partialKeepHold.status).toBe(200);

    const stmtKeepHold = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { disputedHeldAgorot: number; eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
    };
    // ord2 (9500) is eligible; ord1 has 5700 held and 0 recoverable (no double deduction!)
    expect(stmtKeepHold.summary.disputedHeldAgorot).toBe(5700);
    expect(stmtKeepHold.summary.eligiblePayableAgorot).toBe(9500);
    expect(stmtKeepHold.summary.recoverableFromSellerAgorot).toBe(0);
    expect(stmtKeepHold.summary.reconciliationDiffAgorot).toBe(0);

    const rel1 = releaseOrderDisputeHold({ db: bundle.db, sqlite: bundle.sqlite, now }, ord1.id);
    expect(rel1.ok).toBe(true);
    if (rel1.ok) {
      expect(rel1.releasedAmountAgorot).toBe(5700);
    }

    // Case 2: Partial refund on ord2 (3000), then place dispute hold on partially_refunded ord2 -> holds remaining 6650
    const partial2 = await app.request(`/api/admin/orders/${ord2.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'تعويض جزئي أول',
        principalAgorot: 3000,
        actualRefundedAgorot: 3000,
      }),
    });
    expect(partial2.status).toBe(200);

    const holdAfterPartial = await app.request(`/api/admin/orders/${ord2.id}/dispute-hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'نزاع لاحق على باقي الطلب' }),
    });
    expect(holdAfterPartial.status).toBe(200);
    const holdJson = (await holdAfterPartial.json()) as { heldAmountAgorot: number };
    expect(holdJson.heldAmountAgorot).toBe(6650);

    // Exhausting remaining 7000 via partial-refund upgrades ord2 to full refunded and releases hold
    const exhaustPartial = await app.request(`/api/admin/orders/${ord2.id}/partial-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'استرداد باقي القيمة بالكامل',
        principalAgorot: 7000,
        actualRefundedAgorot: 7000,
      }),
    });
    expect(exhaustPartial.status).toBe(200);
    const exhaustJson = (await exhaustPartial.json()) as { paymentStatus: string; remainingRefundableAgorot: number };
    expect(exhaustJson.paymentStatus).toBe('refunded');
    expect(exhaustJson.remainingRefundableAgorot).toBe(0);

    const ord2Row = bundle.db.select().from(orders).where(eq(orders.id, ord2.id)).get()!;
    expect(ord2Row.paymentStatus).toBe('refunded');
    expect(ord2Row.custodyStatus).toBe('refunded');
    expect(ord2Row.isDisputed).toBe(false);

    // Final statement: only ord1's remaining 5700 is payable, 0 held, 0 reconciliation issues
    const finalStmt = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { disputedHeldAgorot: number; eligiblePayableAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(finalStmt.summary.disputedHeldAgorot).toBe(0);
    expect(finalStmt.summary.eligiblePayableAgorot).toBe(5700);
    expect(finalStmt.summary.reconciliationDiffAgorot).toBe(0);
    expect(finalStmt.reconciliationIssues).toEqual([]);
  });

  it('pays out new sales after pre-payout full refund and post-payout full refund without DISPUTED_OR_REFUNDED_IN_READY_BATCH', async () => {
    const { app, bundle, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'نادر');
    const buyer = await verifyUser(app, '+970599222222', 'هدى');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة أ', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة ب', priceAgorot: 10000 });
    const l3 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة ج', priceAgorot: 20000 });

    // Pre-payout full refund on ord1 (10000 -> net 0) + new sale ord2 (10000 -> net 9500)
    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const fullRef1 = await app.request(`/api/admin/orders/${ord1.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'استرداد كامل قبل التسوية', actualRefundedAgorot: 10000 }),
    });
    expect(fullRef1.status).toBe(200);

    const ord2 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run1 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run1.status).toBe(201);
    const stl1 = ((await run1.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl1.payableAgorot).toBe(9500);

    // Marking paid MUST succeed (ord1 is zero-net fully reversed)
    const pay1 = await app.request(`/api/admin/settlements/${stl1.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(pay1.status).toBe(200);

    // Post-payout full refund on ord2 (-9500 recovery) + new sale ord3 (+19000) -> net payable 9500
    const fullRef2 = await app.request(`/api/admin/orders/${ord2.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'استرداد كامل بعد الصرف', actualRefundedAgorot: 10000 }),
    });
    expect(fullRef2.status).toBe(200);

    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l3.id, variantId: l3.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run2 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run2.status).toBe(201);
    const stl2 = ((await run2.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl2.payableAgorot).toBe(9500);

    // Marking paid MUST succeed (ord2 is negative post-payout recovery)
    const pay2 = await app.request(`/api/admin/settlements/${stl2.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(pay2.status).toBe(200);

    const stmtEnd = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(stmtEnd.summary.eligiblePayableAgorot).toBe(0);
    expect(stmtEnd.summary.recoverableFromSellerAgorot).toBe(0);
    expect(stmtEnd.summary.reconciliationDiffAgorot).toBe(0);
    expect(stmtEnd.reconciliationIssues).toEqual([]);
  });

  it('settles positive future earnings net of a post-payout dispute hold and handles both release and refund recovery', async () => {
    const { app, bundle, now, advanceHours } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'رامي');
    const buyer = await verifyUser(app, '+970599222222', 'دانا');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 1', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 2', priceAgorot: 20000 });
    const l3 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 3', priceAgorot: 10000 });
    const l4 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة 4', priceAgorot: 20000 });

    // Branch A: post-payout hold on ord1 (-9500), new sale ord2 (+19000) -> pay 9500 -> release hold -> pay remaining 9500
    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run1 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run1.status).toBe(201);
    const stl1 = ((await run1.json()) as { settlement: { id: string } }).settlement;
    expect(
      (await app.request(`/api/admin/settlements/${stl1.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({}) })).status,
    ).toBe(200);

    // Place post-payout dispute hold on ord1
    expect(
      (await app.request(`/api/admin/orders/${ord1.id}/dispute-hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ reason: 'نزاع بعد الصرف' }),
      })).status,
    ).toBe(200);

    // New sale ord2 (+19000 net) -> net payable after -9500 hold is 9500
    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run2 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run2.status).toBe(201);
    const stl2 = ((await run2.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl2.payableAgorot).toBe(9500);

    expect(
      (await app.request(`/api/admin/settlements/${stl2.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({}) })).status,
    ).toBe(200);

    // Release ord1 hold -> +9500 becomes payable and settles cleanly
    const rel = releaseOrderDisputeHold({ db: bundle.db, sqlite: bundle.sqlite, now }, ord1.id);
    expect(rel.ok).toBe(true);

    const run3 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run3.status).toBe(201);
    const stl3 = ((await run3.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl3.payableAgorot).toBe(9500);
    expect(
      (await app.request(`/api/admin/settlements/${stl3.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({}) })).status,
    ).toBe(200);

    // Branch B: post-payout hold on ord3 (-9500), new sale ord4 (+19000) -> pay 9500 -> full refund ord3 -> balance 0
    const ord3 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l3.id, variantId: l3.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);
    const run4 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run4.status).toBe(201);
    const stl4 = ((await run4.json()) as { settlement: { id: string } }).settlement;
    expect(
      (await app.request(`/api/admin/settlements/${stl4.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({}) })).status,
    ).toBe(200);

    expect(
      (await app.request(`/api/admin/orders/${ord3.id}/dispute-hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ reason: 'نزاع ثانٍ بعد الصرف' }),
      })).status,
    ).toBe(200);

    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l4.id, variantId: l4.variants[0]!.id, quantity: 1 },
    ]);
    advanceHours(25);

    const run5 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run5.status).toBe(201);
    const stl5 = ((await run5.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(stl5.payableAgorot).toBe(9500);
    expect(
      (await app.request(`/api/admin/settlements/${stl5.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie }, body: JSON.stringify({}) })).status,
    ).toBe(200);

    // Resolve ord3 via full refund -> recovery already taken from stl5, seller owes 0 and is owed 0
    const ref3 = await app.request(`/api/admin/orders/${ord3.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'استرداد كامل لحسم النزاع', actualRefundedAgorot: 10000 }),
    });
    expect(ref3.status).toBe(200);

    const finalStmt = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { disputedHeldAgorot: number; eligiblePayableAgorot: number; recoverableFromSellerAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(finalStmt.summary.disputedHeldAgorot).toBe(0);
    expect(finalStmt.summary.eligiblePayableAgorot).toBe(0);
    expect(finalStmt.summary.recoverableFromSellerAgorot).toBe(0);
    expect(finalStmt.summary.reconciliationDiffAgorot).toBe(0);
    expect(finalStmt.reconciliationIssues).toEqual([]);
  });

  it('shows pending-window dispute hold once on seller statement even before eligibility', async () => {
    const { app, bundle } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'ياسمين');
    const buyer = await verifyUser(app, '+970599222222', 'كريم');

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة معلقة 1', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة معلقة 2', priceAgorot: 10000 });

    const ord1 = await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
    ]);

    // Still inside 24h return window -> place dispute hold on ord1
    expect(
      (await app.request(`/api/admin/orders/${ord1.id}/dispute-hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ reason: 'نزاع ضمن مهلة الإرجاع' }),
      })).status,
    ).toBe(200);

    const stmt1 = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { pendingEligibilityAgorot: number; disputedHeldAgorot: number; eligiblePayableAgorot: number; reconciliationDiffAgorot: number };
      reconciliationIssues: unknown[];
    };
    expect(stmt1.summary.pendingEligibilityAgorot).toBe(0);
    expect(stmt1.summary.disputedHeldAgorot).toBe(9500);
    expect(stmt1.summary.pendingEligibilityAgorot + stmt1.summary.disputedHeldAgorot).toBe(9500);
    expect(stmt1.summary.eligiblePayableAgorot).toBe(0);
    expect(stmt1.summary.reconciliationDiffAgorot).toBe(0);
    expect(stmt1.reconciliationIssues).toEqual([]);

    // Complete a second pending order (ord2) -> pendingEligibilityAgorot = 9500, disputedHeldAgorot = 9500
    await completeOrder(app, admin.cookie, seller.cookie, buyer.cookie, [
      { listingId: l2.id, variantId: l2.variants[0]!.id, quantity: 1 },
    ]);

    const stmt2 = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as {
      summary: { pendingEligibilityAgorot: number; disputedHeldAgorot: number; reconciliationDiffAgorot: number };
    };
    expect(stmt2.summary.pendingEligibilityAgorot).toBe(9500);
    expect(stmt2.summary.disputedHeldAgorot).toBe(9500);
    expect(stmt2.summary.reconciliationDiffAgorot).toBe(0);
  });
});
