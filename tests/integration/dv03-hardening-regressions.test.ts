import Database from 'better-sqlite3';
import { MIGRATIONS } from '../../src/server/db/migrations';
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
import {
  cashCollectionEvents,
  ledgerEntries,
  listingVariants,
  listings,
  users,
  weeklySettlements,
} from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import {
  archiveExpiredListings,
  expireStaleHolds,
  getVariantAvailability,
} from '../../src/server/services/inventory-service';

describe('DV-03 Hardening Regressions (P0–P3 & Seams A–F)', () => {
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

  function setupHarness(options?: {
    inspectionCompletionHours?: number;
    inspectionDecisionHours?: number;
    defaultBankTransferFeeAgorot?: number;
    cashProvider?: CashCollectionProvider;
  }) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-hardening-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));
    handles.push({ bundle, tmpDir });

    let currentMs = Date.parse('2026-12-17T10:00:00.000Z');
    const now = () => new Date(currentMs);
    const advanceHours = (h: number) => {
      currentMs += h * 60 * 60 * 1000;
    };
    const advanceDays = (d: number) => advanceHours(d * 24);

    const app = createApp({
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      cashProvider: options?.cashProvider,
      now,
      config: {
        inspectionCompletionHours: options?.inspectionCompletionHours ?? 24,
        inspectionDecisionHours: options?.inspectionDecisionHours ?? 24,
        defaultBankTransferFeeAgorot: options?.defaultBankTransferFeeAgorot ?? 500,
      },
    });

    return { app, bundle, tmpDir, now, advanceHours, advanceDays };
  }

  async function sampleJpeg() {
    return sharp({
      create: { width: 80, height: 80, channels: 3, background: { r: 40, g: 85, b: 60 } },
    })
      .jpeg()
      .toBuffer();
  }

  function cookieFrom(res: Response) {
    return res.headers.get('set-cookie')!.split(';')[0]!;
  }

  async function verifyUser(
    app: ReturnType<typeof createApp>,
    phone: string,
    aliasName: string,
  ) {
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
        titleAr: 'جاكيت شتوي نظيف',
        descriptionAr: 'جاكيت مبطن مناسب للأجواء الباردة.',
        colorAr: 'كحلي',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 52, lengthCm: 66 },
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
        variants: Array<{ id: string; sizeLabel: string; physicalStock: number; isInspected: boolean }>;
      };
    };

    if (overrides.serviceMode !== 'managed') {
      const modRes = await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ decision: 'approve' }),
      });
      expect(modRes.status).toBe(200);
    }
    return created.listing;
  }

  async function submitSingleOrder(
    app: ReturnType<typeof createApp>,
    buyerCookie: string,
    listingId: string,
    variantId: string,
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier' = 'shop_pickup',
  ) {
    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerCookie },
      body: JSON.stringify({
        fulfillmentMethod,
        items: [{ listingId, variantId, quantity: 1 }],
      }),
    });
    expect(startRes.status).toBe(201);
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };
    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerCookie },
      body: JSON.stringify({ delivery: { town: 'جنين', landmark: 'شارع المدرسة، بجانب المسجد' } }),
    });
    expect(subRes.status).toBe(201);
    const subJson = (await subRes.json()) as {
      checkoutGroupId: string;
      orders: Array<{ id: string; subtotalAgorot: number; quotedDeliveryFeeAgorot: number }>;
    };
    return {
      checkoutGroupId: subJson.checkoutGroupId,
      order: subJson.orders[0]!,
    };
  }

  it('P1-10 & P1-11: enforces CSRF Origin, OTP superseding/rate-limits, contact checks, and managed intake activation', async () => {
    const { app, bundle } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'أم كريم');

    // Superseded OTP challenge cannot be replayed once a newer OTP was requested
    const otp1Res = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+970599555551' }),
    });
    const otp1 = ((await otp1Res.json()) as { devCode: string }).devCode;

    const otp2Res = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+970599555551' }),
    });
    const otp2 = ((await otp2Res.json()) as { devCode: string }).devCode;

    const replayOld = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+970599555551',
        code: otp1,
        aliasName: 'زائر',
        area: 'جنين',
        isAdultConfirmed: true,
      }),
    });
    expect(replayOld.status).toBe(400);

    // Contact filter on aliasName rejected (400) even with latest OTP
    const phoneInAlias = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+970599555551',
        code: otp2,
        aliasName: '0599112233 تواصل',
        area: 'جنين',
        isAdultConfirmed: true,
      }),
    });
    expect(phoneInAlias.status).toBe(400);

    // Rate limit on 6th OTP within 10 minutes (MAX_OTPS_PER_WINDOW = 5)
    for (let i = 0; i < 3; i += 1) {
      await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '+970599555551' }),
      });
    }
    const rateLimitedRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+970599555551' }),
    });
    expect(rateLimitedRes.status).toBe(429);

    // Cross-origin mutating request rejected (403)
    const csrfRes = await app.request('/api/seller/payout-method', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: seller.cookie,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ payoutMethod: 'bank_transfer' }),
    });
    expect(csrfRes.status).toBe(403);

    // Phone/link in merchant shopName rejected (400)
    const badMerchant = await app.request('/api/auth/merchant-application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        shopName: 'متجر 0599887766',
        area: 'جنين',
        proofNote: 'رخصة محل سارية المفعول',
      }),
    });
    expect(badMerchant.status).toBe(400);

    // Managed listing cannot be approved by moderation without physical intake
    const managed = await createApprovedListing(app, admin.cookie, seller.cookie, {
      serviceMode: 'managed',
      estimatedValueAgorot: 10000,
    });
    const premApprove = await app.request(`/api/admin/moderation/listings/${managed.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(premApprove.status).toBe(409);

    const intakeRes = await app.request(`/api/admin/managed/${managed.id}/intake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ estimatedValueAgorot: 10000 }),
    });
    expect(intakeRes.status).toBe(200);
    const intakeJson = (await intakeRes.json()) as {
      listingId: string;
      moderationStatus: string;
      managedIntakeAt: string | null;
    };
    expect(intakeJson.listingId).toBe(managed.id);
    expect(intakeJson.moderationStatus).toBe('active');
    expect(intakeJson.managedIntakeAt).toBeTruthy();
    const managedDetail = (await (await app.request(`/api/listings/${managed.id}`)).json()) as {
      listing: { isInspected: boolean };
    };
    expect(managedDetail.listing.isInspected).toBe(true);
  });

  it('P0-01, P0-02, P0-03, P0-04, P1-01, P1-03, P1-04 & Seam F: financial guards, idempotency, invalidation, reconciliation & post-payout recovery', async () => {
    const { provider, counts } = createSpyCashProvider();
    const { app, bundle, advanceHours } = setupHarness({
      defaultBankTransferFeeAgorot: 750,
      cashProvider: provider,
    });

    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'سلمى');
    const buyer = await verifyUser(app, '+970599222222', 'نور');

    // Seller cannot override server defaultBankTransferFeeAgorot
    const pmRes = await app.request('/api/seller/payout-method', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        payoutMethod: 'bank_transfer',
        bankTransferFeeAgorot: 0,
        bankName: 'بنك فلسطين',
        bankIban: 'PS92PALS000000000123456789012',
        bankHolderName: 'سلمى',
      }),
    });
    expect(pmRes.status).toBe(200);
    const pmJson = (await pmRes.json()) as {
      bankTransferFeeAgorot: number;
      disclosedBankTransferFeeAgorot: number;
    };
    expect(pmJson.bankTransferFeeAgorot).toBe(750);
    expect(pmJson.disclosedBankTransferFeeAgorot).toBe(750);

    // Switch back to cash_shop so payout math is crisp ₪190 - ₪0 for clean assertions
    await app.request('/api/seller/payout-method', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ payoutMethod: 'cash_shop' }),
    });

    const l1 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة أولى', priceAgorot: 10000 });
    const l2 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة ثانية', priceAgorot: 10000 });
    const l3 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة ثالثة', priceAgorot: 10000 });
    const l4 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة رابعة', priceAgorot: 10000 });
    const l5 = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة خامسة', priceAgorot: 10000 });

    // P0-03: duplicate variantId lines rejected (400)
    const dupLineRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [
          { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
          { listingId: l1.id, variantId: l1.variants[0]!.id, quantity: 1 },
        ],
      }),
    });
    expect(dupLineRes.status).toBe(400);

    // Start & submit Order 1 (shop_pickup) & Order 2 (direct_courier) & Order 3 (for cancel + refund guard)
    const { order: ord1 } = await submitSingleOrder(app, buyer.cookie, l1.id, l1.variants[0]!.id, 'shop_pickup');
    const { order: ord2 } = await submitSingleOrder(app, buyer.cookie, l2.id, l2.variants[0]!.id, 'direct_courier');
    const { order: ord3 } = await submitSingleOrder(app, buyer.cookie, l3.id, l3.variants[0]!.id, 'shop_pickup');
    const { order: ord4 } = await submitSingleOrder(app, buyer.cookie, l4.id, l4.variants[0]!.id, 'shop_pickup');

    // P0-01: refund on unpaid order rejected (409)
    const unpaidRefund = await app.request(`/api/admin/orders/${ord3.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'تجربة قبل الدفع' }),
    });
    expect(unpaidRefund.status).toBe(409);

    // Cancel ord3 before custody, then reject refund on cancelled order (409)
    const cancelRes = await app.request(`/api/seller/orders/${ord3.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ reason: 'انباعت خارج التطبيق' }),
    });
    expect(cancelRes.status).toBe(200);
    const cancelledRefund = await app.request(`/api/admin/orders/${ord3.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'بعد الإلغاء' }),
    });
    expect(cancelledRefund.status).toBe(409);

    // P1-01: handover before seller confirmation & hub arrival rejected (409)
    const earlyHandover = await app.request(`/api/admin/orders/${ord1.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(earlyHandover.status).toBe(409);

    expect(
      (await app.request(`/api/seller/orders/${ord1.id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } }))
        .status,
    ).toBe(200);
    const preArriveHandover = await app.request(`/api/admin/orders/${ord1.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(preArriveHandover.status).toBe(409);

    // Confirm ord1 arrive-hub works once and rejects duplicates (409) & rejects cancel after custody (409)
    expect(
      (await app.request(`/api/admin/orders/${ord1.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (await app.request(`/api/admin/orders/${ord1.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } }))
        .status,
    ).toBe(409);
    expect(
      (
        await app.request(`/api/seller/orders/${ord1.id}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
          body: JSON.stringify({ reason: 'محاولة إلغاء بعد الاستلام بالمركز' }),
        })
      ).status,
    ).toBe(409);

    // P1-04: shop_pickup rejects non-zero delivery fee (400)
    const shopFeeRes = await app.request(`/api/admin/orders/${ord1.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 2000 }),
    });
    expect(shopFeeRes.status).toBe(400);

    // P1-03: manual receiptRef on ord1 -> 200
    const hand1 = await app.request(`/api/admin/orders/${ord1.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        custodian: 'shop',
        actualCollectedAgorot: 10000,
        deliveryFeeAgorot: 0,
        receiptRef: 'RCP-DUP-REF-1',
      }),
    });
    expect(hand1.status).toBe(200);

    // P1-01/P1-04/P1-03 on ord2 (direct_courier)
    expect(
      (await app.request(`/api/seller/orders/${ord2.id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (await app.request(`/api/seller/orders/${ord2.id}/ready-for-courier`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: seller.cookie }, body: JSON.stringify({}) }))
        .status,
    ).toBe(200);

    // Wrong delivery fee on direct_courier (1000 instead of quoted 2000) -> 409
    const badHubFee = await app.request(`/api/admin/orders/${ord2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'courier', actualCollectedAgorot: 11000, deliveryFeeAgorot: 1000 }),
    });
    expect(badHubFee.status).toBe(409);

    // Duplicate receiptRef -> 409
    const dupRef = await app.request(`/api/admin/orders/${ord2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        custodian: 'courier',
        actualCollectedAgorot: 12000,
        deliveryFeeAgorot: 2000,
        receiptRef: 'RCP-DUP-REF-1',
      }),
    });
    expect(dupRef.status).toBe(409);

    // P1-03 idempotencyKey replay on ord2 handover calls cashProvider once
    const hand2a = await app.request(`/api/admin/orders/${ord2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        custodian: 'courier',
        actualCollectedAgorot: 12000,
        deliveryFeeAgorot: 2000,
        idempotencyKey: 'idem-handover-ord2',
      }),
    });
    expect(hand2a.status).toBe(200);
    const hand2b = await app.request(`/api/admin/orders/${ord2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        custodian: 'courier',
        actualCollectedAgorot: 12000,
        deliveryFeeAgorot: 2000,
        idempotencyKey: 'idem-handover-ord2',
      }),
    });
    expect(hand2b.status).toBe(200);
    expect((await app.request(`/api/admin/orders/${ord2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 12000, deliveryFeeAgorot: 2000,
        idempotencyKey: 'idem-handover-ord2' }),
    })).status).toBe(409);
    expect(counts.collect).toBe(1);

    // P0-03: direct physical stock shortfall blocks handover (409) without silent clamping
    expect(
      (await app.request(`/api/seller/orders/${ord4.id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (await app.request(`/api/admin/orders/${ord4.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } }))
        .status,
    ).toBe(200);
    bundle.db
      .update(listingVariants)
      .set({ physicalStock: 0 })
      .where(eq(listingVariants.id, l4.variants[0]!.id))
      .run();
    const shortHandover = await app.request(`/api/admin/orders/${ord4.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    expect(shortHandover.status).toBe(409);

    // P0-01: wrong actualRefundedAgorot (0 or mismatched) rejected (409)
    const badRefundAmt = await app.request(`/api/admin/orders/${ord2.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'مبلغ خاطئ', actualRefundedAgorot: 0 }),
    });
    expect(badRefundAmt.status).toBe(409);

    // P0-02: advance past return window, run weekly settlement covering ord1 + ord2 (₪190), then dispute ord2 -> settlement invalidated & mark-paid blocked (409)
    advanceHours(25);
    const run1 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run1.status).toBe(201);
    const settle1 = ((await run1.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(settle1.payableAgorot).toBe(19000);

    // Buyer DTO privacy: dispute reason, commissionAgorot, sellerProceedsAgorot absent from GET /api/orders/buyer
    expect(
      (
        await app.request(`/api/admin/orders/${ord2.id}/dispute-hold`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
          body: JSON.stringify({ reason: 'سبب داخلي سري للنزاع' }),
        })
      ).status,
    ).toBe(200);

    const buyerOrdersJson = (await (
      await app.request('/api/orders/buyer', { headers: { Cookie: buyer.cookie } })
    ).json()) as { items: Array<Record<string, unknown>> };
    const buyerOrd2 = buyerOrdersJson.items.find((o) => o.id === ord2.id)!;
    expect(buyerOrd2.isDisputed).toBe(true);
    expect('disputeReason' in buyerOrd2).toBe(false);
    expect('commissionAgorot' in buyerOrd2).toBe(false);
    expect('sellerProceedsAgorot' in buyerOrd2).toBe(false);

    const s1AfterDispute = bundle.db
      .select()
      .from(weeklySettlements)
      .where(eq(weeklySettlements.id, settle1.id))
      .get()!;
    expect(s1AfterDispute.status).toBe('invalidated');

    const payInvalidated = await app.request(`/api/admin/settlements/${settle1.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    expect(payInvalidated.status).toBe(409);

    // Subsequent settlement excludes disputed ord2 and pays only ord1 (₪95), idempotent across repeated mark-paid
    const run2 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(run2.status).toBe(201);
    const settle2 = ((await run2.json()) as { settlement: { id: string; payableAgorot: number } }).settlement;
    expect(settle2.payableAgorot).toBe(9500);

    const pay2a = await app.request(`/api/admin/settlements/${settle2.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ idempotencyKey: 'idem-payout-settle2' }),
    });
    expect(pay2a.status).toBe(200);
    const pay2b = await app.request(`/api/admin/settlements/${settle2.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ idempotencyKey: 'idem-payout-settle2' }),
    });
    expect(pay2b.status).toBe(200);
    expect((await app.request(`/api/admin/settlements/${settle2.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ idempotencyKey: 'idem-payout-settle2', receiptRef: 'different-receipt' }),
    })).status).toBe(409);
    expect(counts.payout).toBe(1);

    // Post-payout refund on ord1 with idempotencyKey replay surfaces recoverableFromSellerAgorot > 0
    const rfd1a = await app.request(`/api/admin/orders/${ord1.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'استرداد بعد صرف الدفعة',
        actualRefundedAgorot: 10000,
        idempotencyKey: 'idem-refund-ord1',
      }),
    });
    expect(rfd1a.status).toBe(200);
    const rfd1b = await app.request(`/api/admin/orders/${ord1.id}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        reason: 'استرداد بعد صرف الدفعة',
        actualRefundedAgorot: 10000,
        idempotencyKey: 'idem-refund-ord1',
      }),
    });
    expect(rfd1b.status).toBe(200);
    expect(counts.refund).toBe(1);

    const stmtAfterPostPayout = (await (
      await app.request('/api/seller/statement', { headers: { Cookie: seller.cookie } })
    ).json()) as { summary: { recoverableFromSellerAgorot: number } };
    expect(stmtAfterPostPayout.summary.recoverableFromSellerAgorot).toBe(9500);

    // P0-04: create & complete ord5, then delete cash receipt -> independent reconciliation fails naming ord5.id and blocks run-weekly
    const { order: ord5 } = await submitSingleOrder(app, buyer.cookie, l5.id, l5.variants[0]!.id, 'shop_pickup');
    expect(
      (await app.request(`/api/seller/orders/${ord5.id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (await app.request(`/api/admin/orders/${ord5.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (
        await app.request(`/api/admin/orders/${ord5.id}/handover`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
          body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
        })
      ).status,
    ).toBe(200);

    // Damage the books by hand. The database normally refuses this.
    bundle.sqlite.exec('DROP TRIGGER guard_cash_events_delete; DROP TRIGGER guard_ledger_delete;');
    bundle.db.delete(cashCollectionEvents).where(eq(cashCollectionEvents.orderId, ord5.id)).run();
    const blockedRun = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(blockedRun.status).toBe(409);
    const blockedJson = (await blockedRun.json()) as {
      error: string;
      issues: Array<{ detail: string; orderId?: string }>;
    };
    expect(
      blockedJson.issues.some((i) => i.orderId === ord5.id || i.detail.includes(ord5.id)),
    ).toBe(true);

    // Also test tampered ledger row on an isolated clean seller
    const seller2 = await verifyUser(app, '+970599666666', 'رامي');
    const l6 = await createApprovedListing(app, admin.cookie, seller2.cookie, { titleAr: 'قطعة سادسة', priceAgorot: 10000 });
    const { order: ord6 } = await submitSingleOrder(app, buyer.cookie, l6.id, l6.variants[0]!.id, 'shop_pickup');
    await app.request(`/api/seller/orders/${ord6.id}/confirm`, { method: 'POST', headers: { Cookie: seller2.cookie } });
    await app.request(`/api/admin/orders/${ord6.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } });
    await app.request(`/api/admin/orders/${ord6.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
    });
    advanceHours(25);
    // Delete the platform_commission entry for ord6
    bundle.sqlite
      .prepare(`DELETE FROM ledger_entries WHERE order_id = ? AND entry_type = 'platform_commission'`)
      .run(ord6.id);
    const blockedRun2 = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller2.userId }),
    });
    expect(blockedRun2.status).toBe(409);
    const blockedJson2 = (await blockedRun2.json()) as {
      issues: Array<{ detail: string; orderId?: string }>;
    };
    expect(
      blockedJson2.issues.some((i) => i.orderId === ord6.id || i.detail.includes(ord6.id)),
    ).toBe(true);
    expect(bundle.db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, ord6.id)).all().length).toBe(1);
  });

  it('P1-02: mixed personal and merchant cart from the same approved shop owner splits into two isolated orders', async () => {
    const { app, bundle } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const owner = await verifyUser(app, '+970599111111', 'خالد');
    await app.request('/api/auth/merchant-application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ shopName: 'بوتيك الجليل', area: 'جنين', proofNote: 'سجل تجاري' }),
    });
    await app.request(`/api/admin/merchants/${owner.userId}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });

    const personalItem = await createApprovedListing(app, admin.cookie, owner.cookie, {
      sellerChannel: 'personal',
      titleAr: 'معطف شخصي للعرض',
      priceAgorot: 10000,
    });
    const merchantItem = await createApprovedListing(app, admin.cookie, owner.cookie, {
      sellerChannel: 'merchant',
      titleAr: 'معطف محل بخصم',
      regularPriceAgorot: 20000,
      priceAgorot: 17000,
    });

    const buyer = await verifyUser(app, '+970599222222', 'مشتري');
    expect(
      (
        await app.request('/api/cart/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
          body: JSON.stringify({ listingId: personalItem.id, variantId: personalItem.variants[0]!.id, quantity: 1 }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request('/api/cart/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
          body: JSON.stringify({ listingId: merchantItem.id, variantId: merchantItem.variants[0]!.id, quantity: 1 }),
        })
      ).status,
    ).toBe(201);

    const cartJson = (await (
      await app.request('/api/cart', { headers: { Cookie: buyer.cookie } })
    ).json()) as { groups: Array<{ sellerChannel: string }> };
    expect(cartJson.groups).toHaveLength(2);
    expect(cartJson.groups.map((g) => g.sellerChannel).sort()).toEqual(['merchant', 'personal']);

    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(startRes.status).toBe(201);
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };

    const subRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(subRes.status).toBe(201);
    const subJson = (await subRes.json()) as {
      orders: Array<{ id: string; sellerChannel: string; returnPolicyCode: string }>;
    };
    expect(subJson.orders).toHaveLength(2);
    const pOrd = subJson.orders.find((o) => o.sellerChannel === 'personal')!;
    const mOrd = subJson.orders.find((o) => o.sellerChannel === 'merchant')!;
    expect(pOrd.returnPolicyCode).toBe('individual_discretion');
    expect(mOrd.returnPolicyCode).toBe('merchant_48h_fit');
    expect('sellerProceedsAgorot' in pOrd).toBe(false);

    const sellerOrdersJson = (await (
      await app.request('/api/orders/seller', { headers: { Cookie: owner.cookie } })
    ).json()) as {
      items: Array<{ id: string; sellerChannel: string; sellerProceedsAgorot: number }>;
    };
    expect(sellerOrdersJson.items.find((o) => o.id === pOrd.id)?.sellerProceedsAgorot).toBe(9500);
    expect(sellerOrdersJson.items.find((o) => o.id === mOrd.id)?.sellerProceedsAgorot).toBe(16150);
  });

  it('P1-05: lazy delayed_buyer_choice, premature choice guard, and clean split_delivery two-batch handover', async () => {
    const { app, bundle, advanceDays } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller1 = await verifyUser(app, '+970599111111', 'بائع 1');
    const seller2 = await verifyUser(app, '+970599222222', 'بائع 2');
    const buyer = await verifyUser(app, '+970599333333', 'مشتري');

    const item1 = await createApprovedListing(app, admin.cookie, seller1.cookie, { titleAr: 'قميص أول', priceAgorot: 8000 });
    const item2 = await createApprovedListing(app, admin.cookie, seller2.cookie, { titleAr: 'قميص ثاني', priceAgorot: 9000 });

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
    const subJson = (await (
      await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ delivery: { town: 'جنين', landmark: 'شارع المدرسة، بجانب المسجد' } }),
      })
    ).json()) as {
      checkoutGroupId: string;
      orders: Array<{ id: string; sellerId: string }>;
    };
    const order1 = subJson.orders.find((o) => o.sellerId === seller1.userId)!;
    const order2 = subJson.orders.find((o) => o.sellerId === seller2.userId)!;

    // Premature delay-choice before delay deadline rejected (409)
    const premature = await app.request(`/api/orders/groups/${subJson.checkoutGroupId}/delay-choice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ choice: 'wait' }),
    });
    expect(premature.status).toBe(409);

    // Advance 4 days past 72h readyByAt: GET /orders/groups/:id lazily evaluates delayed_buyer_choice even before arrive-hub
    advanceDays(4);
    const lazyRes = await app.request(`/api/orders/groups/${subJson.checkoutGroupId}`, {
      headers: { Cookie: buyer.cookie },
    });
    expect(lazyRes.status).toBe(200);
    const lazyJson = (await lazyRes.json()) as { group: { status: string } };
    expect(lazyJson.group.status).toBe('delayed_buyer_choice');

    // Seller 1 confirms and arrives at hub; buyer picks split_delivery with consent -> batch 1 handed over, batch 2 follows cleanly
    await app.request(`/api/seller/orders/${order1.id}/confirm`, { method: 'POST', headers: { Cookie: seller1.cookie } });
    await app.request(`/api/admin/orders/${order1.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } });

    const splitRes = await app.request(`/api/orders/groups/${subJson.checkoutGroupId}/delay-choice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        choice: 'split_delivery',
        consentGiven: true,
        consentedExtraFeeAgorot: 2000,
      }),
    });
    expect(splitRes.status).toBe(200);

    // Batch 1 handover uses ₪20 delivery fee
    const hand1 = await app.request(`/api/admin/orders/${order1.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'courier', actualCollectedAgorot: 10000, deliveryFeeAgorot: 2000 }),
    });
    expect(hand1.status).toBe(200);

    // Seller 2 later confirms late & arrives -> batch 2 cleanly uses the buyer-consented ₪20 parcel fee
    const conf2 = await app.request(`/api/seller/orders/${order2.id}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller2.cookie },
    });
    expect(conf2.status).toBe(200);
    const conf2Json = (await conf2.json()) as { confirmedLate: boolean };
    expect(conf2Json.confirmedLate).toBe(true);

    expect(
      (await app.request(`/api/admin/orders/${order2.id}/arrive-hub`, { method: 'POST', headers: { Cookie: admin.cookie } }))
        .status,
    ).toBe(200);
    const hand2 = await app.request(`/api/admin/orders/${order2.id}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ custodian: 'courier', actualCollectedAgorot: 11000, deliveryFeeAgorot: 2000 }),
    });
    expect(hand2.status).toBe(200);
  });

  it('P1-06: inspection fulfillment expiry, material_mismatch review lock, fee collection, and per-variant isInspected isolation', async () => {
    const { app, bundle, now, advanceHours } = setupHarness({
      inspectionCompletionHours: 24,
      inspectionDecisionHours: 24,
    });
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'بائعة');
    const buyer1 = await verifyUser(app, '+970599222222', 'ريم');
    const buyer2 = await verifyUser(app, '+970599333333', 'مها');

    // 2-variant listing
    const item = await createApprovedListing(app, admin.cookie, seller.cookie, {
      titleAr: 'فستان بلونين',
      priceAgorot: 12000,
      variants: [
        { sizeLabel: 'M', colorAr: 'أزرق', physicalStock: 1 },
        { sizeLabel: 'L', colorAr: 'أسود', physicalStock: 1 },
      ],
    });
    const varM = item.variants.find((v) => v.sizeLabel === 'M')!;
    const varL = item.variants.find((v) => v.sizeLabel === 'L')!;

    // Confirmed abandoned inspection expires after inspectionCompletionHours and releases stock
    const r1 = await app.request(`/api/listings/${item.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
      body: JSON.stringify({ variantId: varM.id }),
    });
    const insp1Id = ((await r1.json()) as { inspection: { id: string } }).inspection.id;
    expect(
      (await app.request(`/api/seller/inspections/${insp1Id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } }))
        .status,
    ).toBe(200);
    expect(getVariantAvailability(bundle.sqlite, varM.id, now().toISOString())?.availableStock).toBe(0);

    advanceHours(25);
    expireStaleHolds(bundle.sqlite, now().toISOString());
    expect(getVariantAvailability(bundle.sqlite, varM.id, now().toISOString())?.availableStock).toBe(1);

    // Match on Variant M -> requester fee collection pending -> collected_cash; only Variant M is inspected (Variant L & parent remain false)
    const r2 = await app.request(`/api/listings/${item.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer2.cookie },
      body: JSON.stringify({ variantId: varM.id }),
    });
    const insp2Id = ((await r2.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${insp2Id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } });
    const repMatch = await app.request(`/api/admin/inspections/${insp2Id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'match', reportNotes: 'مطابق تماماً' }),
    });
    expect(((await repMatch.json()) as { inspection: { feeCollectionStatus: string } }).inspection.feeCollectionStatus).toBe(
      'pending',
    );

    const setFee = bundle.sqlite.prepare('UPDATE inspection_requests SET fee_collection_status = ? WHERE id = ?');
    setFee.run('waived', insp2Id);
    const rejected = await app.request(`/api/admin/inspections/${insp2Id}/collect-fee`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ actualCollectedAgorot: 500, custodian: 'shop' }),
    });
    expect(rejected.status).toBe(409);
    setFee.run('pending', insp2Id);
    advanceHours(25);
    expireStaleHolds(bundle.sqlite, now().toISOString());
    expect(bundle.sqlite.prepare('SELECT status FROM inspection_requests WHERE id = ?').pluck().get(insp2Id)).toBe('expired');
    const collRes = await app.request(`/api/admin/inspections/${insp2Id}/collect-fee`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ actualCollectedAgorot: 500, custodian: 'shop', idempotencyKey: 'inspection-test' }),
    });
    expect(collRes.status).toBe(200);
    expect((await app.request(`/api/admin/inspections/${insp2Id}/collect-fee`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ actualCollectedAgorot: 500, custodian: 'courier', idempotencyKey: 'inspection-test' }),
    })).status).toBe(409);
    expect(
      ((await collRes.json()) as { feeCollectionStatus: string }).feeCollectionStatus,
    ).toBe('collected_cash');

    const listingDetail = (await (await app.request(`/api/listings/${item.id}`)).json()) as {
      listing: { isInspected: boolean; variants: Array<{ id: string; isInspected: boolean }> };
    };
    expect(listingDetail.listing.variants.find((v) => v.id === varM.id)?.isInspected).toBe(true);
    expect(listingDetail.listing.variants.find((v) => v.id === varL.id)?.isInspected).toBe(false);
    expect(listingDetail.listing.isInspected).toBe(false);

    // material_mismatch on Variant L moves listing to pending_review and stays pending_review even after expiry sweep
    const r3 = await app.request(`/api/listings/${item.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
      body: JSON.stringify({ variantId: varL.id }),
    });
    const insp3Id = ((await r3.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${insp3Id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } });
    await app.request(`/api/admin/inspections/${insp3Id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'material_mismatch', reportNotes: 'اختلاف كبير بالمقاس' }),
    });

    advanceHours(25);
    expireStaleHolds(bundle.sqlite, now().toISOString());
    const afterSweepRow = bundle.db.select().from(listings).where(eq(listings.id, item.id)).get()!;
    expect(afterSweepRow.moderationStatus).toBe('pending_review');
  });

  it('P1-07 & P1-08: blocks report-archived renewal, allows expiry renewal, and enforces offer ownership & single-use', async () => {
    const { app, bundle, now, advanceDays } = setupHarness();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    let seller = await verifyUser(app, '+970599111111', 'بائعة');
    let buyer1 = await verifyUser(app, '+970599222222', 'مشتري 1');
    let buyer2 = await verifyUser(app, '+970599333333', 'مشتري 2');

    // P1-07: report-archived cannot be self-renewed (403); expiry-archived can (200)
    const reportedItem = await createApprovedListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة مخالفة' });
    const repRes = await app.request(`/api/listings/${reportedItem.id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
      body: JSON.stringify({ reason: 'misleading_condition', details: 'وصف غير مطابق للحقيقة' }),
    });
    const { reportId } = (await repRes.json()) as { reportId: string };
    await app.request(`/api/admin/reports/${reportId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ resolution: 'action_taken', note: 'أرشفة بسبب المخالفة', archiveListing: true }),
    });
    const blockedRenew = await app.request(`/api/seller/listings/${reportedItem.id}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ confirmStockAvailable: true }),
    });
    expect(blockedRenew.status).toBe(403);

    const expirableItem = await createApprovedListing(app, admin.cookie, seller.cookie, {
      titleAr: 'قطعة قابلة للتجديد',
      isNegotiable: true,
      priceAgorot: 12000,
      variants: [{ sizeLabel: 'M', colorAr: 'أخضر', physicalStock: 2 }],
    });
    advanceDays(61);
    archiveExpiredListings(bundle.sqlite, now().toISOString());
    // Sessions expire after 30 days; refresh auth tokens after advancing clock by 61 days
    seller = await verifyUser(app, '+970599111111', 'بائعة');
    buyer1 = await verifyUser(app, '+970599222222', 'مشتري 1');
    buyer2 = await verifyUser(app, '+970599333333', 'مشتري 2');

    const allowedRenew = await app.request(`/api/seller/listings/${expirableItem.id}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ confirmStockAvailable: true }),
    });
    expect(allowedRenew.status).toBe(200);

    // P1-08: Offer accepted for buyer1 cannot be used by buyer2 (403, cart stays empty) & cannot be reused after checkout (409)
    const offerRes = await app.request(`/api/listings/${expirableItem.id}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
      body: JSON.stringify({ variantId: expirableItem.variants[0]!.id, offeredPriceAgorot: 9500 }),
    });
    expect(offerRes.status).toBe(201);
    const offerId = ((await offerRes.json()) as { offer: { id: string } }).offer.id;

    expect(
      (
        await app.request(`/api/offers/${offerId}/respond`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
          body: JSON.stringify({ action: 'accept' }),
        })
      ).status,
    ).toBe(200);

    const hijackCart = await app.request('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer2.cookie },
      body: JSON.stringify({
        listingId: expirableItem.id,
        variantId: expirableItem.variants[0]!.id,
        quantity: 1,
        offerId,
      }),
    });
    expect(hijackCart.status).toBe(403);
    const buyer2Cart = (await (
      await app.request('/api/cart', { headers: { Cookie: buyer2.cookie } })
    ).json()) as { groups: unknown[] };
    expect(buyer2Cart.groups).toHaveLength(0);

    // Buyer1 adds & checks out with offerId, consuming it
    expect(
      (
        await app.request('/api/cart/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
          body: JSON.stringify({
            listingId: expirableItem.id,
            variantId: expirableItem.variants[0]!.id,
            quantity: 1,
            offerId,
          }),
        })
      ).status,
    ).toBe(201);
    const start1 = (await (
      await app.request('/api/checkout/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
        body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
      })
    ).json()) as { checkoutSessionId: string };
    expect(
      (await app.request(`/api/checkout/${start1.checkoutSessionId}/submit`, { method: 'POST', headers: { Cookie: buyer1.cookie } }))
        .status,
    ).toBe(201);

    const reuseOffer = await app.request('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer1.cookie },
      body: JSON.stringify({
        listingId: expirableItem.id,
        variantId: expirableItem.variants[0]!.id,
        quantity: 1,
        offerId,
      }),
    });
    expect(reuseOffer.status).toBe(409);
  });

  it('Seam F Search: supports >200 active listings without a 200-item cap and filters by variant-specific prices', async () => {
    const { app, bundle } = setupHarness();
    const seller = await verifyUser(app, '+970599111111', 'متجر كبير');

    const expiresIso = '2027-03-01T00:00:00.000Z';

    // Bulk-insert 205 active listings directly to verify no hardcoded 200-row ceiling
    bundle.sqlite.transaction(() => {
      const insListing = bundle.sqlite.prepare(`
        INSERT INTO listings (
          id, seller_id, seller_channel, editor_mode, listing_type, service_mode, category,
          title_ar, description_ar, color_ar, size_label, size_type, condition, is_sealed,
          no_known_defects, defects_json, measurements_json, price_agorot, fee_rate_bps,
          expected_fee_agorot, expected_proceeds_agorot, is_negotiable, fulfillment_options_json,
          area, moderation_status, is_inspected, has_catalog_photo, normalized_text,
          expires_at, created_at, updated_at
        ) VALUES (?, ?, 'personal', 'simple', 'sale', 'self', 'shirts', ?, 'وصف قياسي', 'أبيض', 'M', 'letter', 'like_new', 0, 1, '[]', '{"chestWidthCm":50,"lengthCm":68}', ?, 500, 750, 14250, 0, '["shop_pickup"]', 'جنين', 'active', 0, 0, ?, ?, ?, ?)
      `);
      const insVar = bundle.sqlite.prepare(`
        INSERT INTO listing_variants (id, listing_id, size_label, color_ar, physical_stock, variant_price_agorot, is_inspected, created_at)
        VALUES (?, ?, ?, 'أبيض', 1, ?, 0, ?)
      `);
      const insFts = bundle.sqlite.prepare(`INSERT INTO listings_fts (listing_id, normalized_text) VALUES (?, ?)`);

      for (let i = 0; i < 205; i += 1) {
        const lid = `lst_bulk_${i}`;
        const created = new Date(Date.parse('2026-12-01T00:00:00.000Z') + i * 1000).toISOString();
        const title = `قميص أبيض ${i}`;
        insListing.run(lid, seller.userId, title, 15000, title, expiresIso, created, created);
        insVar.run(`var_bulk_${i}`, lid, 'M', null, created);
        if (i === 0) {
          // Special variant priced at ₪45 (4500 agorot) on a ₪150 base listing
          insVar.run(`var_special_price`, lid, 'S', 4500, created);
        }
        insFts.run(lid, title);
      }
    })();

    const pageRes = await app.request('/api/listings?limit=50&offset=200');
    expect(pageRes.status).toBe(200);
    const pageJson = (await pageRes.json()) as { total: number; items: Array<{ id: string }> };
    expect(pageJson.total).toBe(205);
    expect(pageJson.items).toHaveLength(5);

    const varPriceRes = await app.request('/api/listings?minPrice=40&maxPrice=50');
    expect(varPriceRes.status).toBe(200);
    const varPriceJson = (await varPriceRes.json()) as { total: number; items: Array<{ id: string }> };
    expect(varPriceJson.total).toBe(1);
    expect(varPriceJson.items[0]!.id).toBe('lst_bulk_0');
  });

  it('upgrades a populated version 1 database without losing seller or listing data', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-mig-'));
    const targetDb = path.join(tmpDir, 'legacy.db');
    const legacy = new Database(targetDb);
    const baseline = MIGRATIONS[0]!;
    baseline.apply(legacy);
    legacy.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
      INSERT INTO users (id, phone_e164, alias_name, created_at)
        VALUES ('seller', '+970599000017', 'بائع', CURRENT_TIMESTAMP);
      INSERT INTO listings (id, seller_id, seller_channel, listing_type, service_mode, category,
        title_ar, description_ar, color_ar, size_label, size_type, condition, price_agorot,
        fee_rate_bps, expected_fee_agorot, expected_proceeds_agorot, area, moderation_status,
        normalized_text, expires_at, created_at, updated_at)
      VALUES ('item','seller','personal','sale','self','trousers','بنطال','قطعة نظيفة','أزرق',
        'M','letter','like_new',12000,500,600,11400,'جنين','active','بنطال',
        '2027-01-01',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    `);
    legacy.prepare('INSERT INTO schema_migrations VALUES (1, ?, CURRENT_TIMESTAMP)').run(baseline.name);
    legacy.close();

    const bundle = openDatabase(targetDb);
    handles.push({ bundle, tmpDir });
    const { sqlite, db } = bundle;
    expect(sqlite.prepare('SELECT version FROM schema_migrations ORDER BY version').pluck().all())
      .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    expect(sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='phone_confirmation_audit'`).all()).toHaveLength(1);
    expect(db.select().from(users).get()).toMatchObject({ id: 'seller', aliasName: 'بائع' });
    expect(db.select().from(listings).get()).toMatchObject({
      id: 'item', sellerId: 'seller', priceAgorot: 12000, expectedProceedsAgorot: 11400,
    });
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN
      ('financial_operations','settlement_allocations','refund_allocations','dispute_holds')`).all()).toHaveLength(4);
  });
});
