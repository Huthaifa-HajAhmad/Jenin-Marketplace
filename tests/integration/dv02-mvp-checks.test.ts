import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { blockedMessageAttempts, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

async function sampleJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 80, height: 80, channels: 3, background: { r: 60, g: 90, b: 70 } },
  })
    .jpeg()
    .toBuffer();
}

describe('DV-02 Integration: MVP Checks #2/#3/#10/#11, Chat, 24h Offers, Grouped Cart & Expiry', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupApp(decisionWindowHours = 24) {
    let clockMs = new Date('2026-12-17T12:00:00.000Z').getTime();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv02-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));
    const app = createApp({
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: () => new Date(clockMs),
      config: { inspectionDecisionHours: decisionWindowHours, acceptedOfferCheckoutHours: 12 },
    });
    handles.push({ bundle, tmpDir });
    return {
      app,
      bundle,
      advanceMinutes: (m: number) => {
        clockMs += m * 60 * 1000;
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

  async function uploadSample(app: ReturnType<typeof createApp>, cookie: string) {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'p.jpg', { type: 'image/jpeg' }));
    const res = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { photoId: string }).photoId;
  }

  async function createAndApproveListing(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    body: Record<string, unknown>,
  ) {
    const photoId = await uploadSample(app, sellerCookie);
    const res = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
      body: JSON.stringify({ photoIds: [photoId], ...body }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as {
      listing: { id: string; variants: Array<{ id: string; sizeLabel: string; availableStock: number }> };
      moderationStatus: string;
    };
    if (created.moderationStatus !== 'active') {
      await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ decision: 'approve' }),
      });
    }
    const detail = (await (await app.request(`/api/listings/${created.listing.id}`)).json()) as {
      listing: { id: string; variants: Array<{ id: string; sizeLabel: string; physicalStock: number; availableStock: number }> };
    };
    return detail.listing;
  }

  it('verifies MVP Check #3: variants, 10-min checkout expiry, outside sale, and permanent order allocation', async () => {
    const { app, bundle, advanceMinutes } = setupApp();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'بائعة');
    const buyerA = await verifyUser(app, '+970599222222', 'مشتري أ');
    const buyerB = await verifyUser(app, '+970599333333', 'مشتري ب');

    const listing = await createAndApproveListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      editorMode: 'advanced',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'shirts',
      titleAr: 'قميص قطني بمقاسين',
      descriptionAr: 'قميص مريح متعدد المقاسات.',
      colorAr: 'أبيض',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'new_with_tags',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 50, lengthCm: 70 },
      priceAgorot: 8000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
      variants: [
        { sizeLabel: 'M', colorAr: 'أبيض', physicalStock: 2 },
        { sizeLabel: 'L', colorAr: 'أبيض', physicalStock: 1 },
      ],
    });

    const variantM = listing.variants.find((v) => v.sizeLabel === 'M')!;
    const variantL = listing.variants.find((v) => v.sizeLabel === 'L')!;

    // Buyer A holds 1 unit of M for 10 minutes
    const holdRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerA.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: listing.id, variantId: variantM.id, quantity: 1 }],
      }),
    });
    expect(holdRes.status).toBe(201);
    const holdJson = (await holdRes.json()) as { checkoutSessionId: string };

    // Seller records 1 outside sale on the UNRESERVED unit of M -> succeeds
    const outside1 = await app.request(`/api/seller/variants/${variantM.id}/outside-sale`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ quantity: 1 }),
    });
    expect(outside1.status).toBe(200);
    // Trying to sell the last unit while it is held by Buyer A fails with 409
    const outside2 = await app.request(`/api/seller/variants/${variantM.id}/outside-sale`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ quantity: 1 }),
    });
    expect(outside2.status).toBe(409);

    // Advance clock 11 minutes: Buyer A's checkout hold expires!
    advanceMinutes(11);
    const lateSubmit = await app.request(`/api/checkout/${holdJson.checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyerA.cookie },
    });
    expect(lateSubmit.status).toBe(410);

    // Expiry restores ONLY the 1 physically remaining unit (not 2!)
    const afterExpiry = (await (await app.request(`/api/listings/${listing.id}`)).json()) as {
      listing: { variants: Array<{ id: string; physicalStock: number; availableStock: number }> };
    };
    const mAfter = afterExpiry.listing.variants.find((v) => v.id === variantM.id)!;
    expect(mAfter.physicalStock).toBe(1);
    expect(mAfter.availableStock).toBe(1);

    // Buyer B submits an order on L (qty 1) within 10 minutes -> stays permanently allocated
    const holdL = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerB.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: listing.id, variantId: variantL.id, quantity: 1 }],
      }),
    });
    expect(holdL.status).toBe(201);
    const { checkoutSessionId } = (await holdL.json()) as { checkoutSessionId: string };
    const subL = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyerB.cookie },
    });
    expect(subL.status).toBe(201);

    // Outside sale on permanently allocated L is blocked
    const outsideL = await app.request(`/api/seller/variants/${variantL.id}/outside-sale`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ quantity: 1 }),
    });
    expect(outsideL.status).toBe(409);
  });

  it('verifies MVP Check #10: inspection request vs confirmation exclusivity, proceed, mismatch decline, and decision expiry', async () => {
    const { app, bundle, advanceMinutes } = setupApp(24);
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111111', 'بائعة');
    const buyerA = await verifyUser(app, '+970599222222', 'مشتري أ');
    const buyerB = await verifyUser(app, '+970599333333', 'مشتري ب');

    const listing = await createAndApproveListing(app, admin.cookie, seller.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'dresses',
      titleAr: 'فستان سهرة لفحص التنافس',
      descriptionAr: 'فستان أنيق لمرة واحدة.',
      colorAr: 'ذهبي',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'worn_once',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 45, waistCm: 37, lengthCm: 138 },
      priceAgorot: 15000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
    });
    const variantId = listing.variants[0]!.id;

    // 1. Request alone leaves item available
    const req1 = await app.request(`/api/listings/${listing.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerA.cookie },
      body: JSON.stringify({ variantId }),
    });
    expect(req1.status).toBe(201);
    const { inspection: insp1 } = (await req1.json()) as { inspection: { id: string } };
    const beforeConfirm = (await (await app.request(`/api/listings/${listing.id}`)).json()) as {
      listing: { variants: Array<{ availableStock: number }> };
    };
    expect(beforeConfirm.listing.variants[0]!.availableStock).toBe(1);

    // 2. Seller confirms -> reserved exclusively for Buyer A; Buyer B blocked (409)
    const conf1 = await app.request(`/api/seller/inspections/${insp1.id}/confirm`, {
      method: 'POST',
      headers: { Cookie: seller.cookie },
    });
    expect(conf1.status).toBe(200);

    const bBlocked = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerB.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: listing.id, variantId, quantity: 1 }],
      }),
    });
    expect(bBlocked.status).toBe(409);

    // 3a. Material mismatch shifts ₪5 fee to seller; decline frees hold & moves listing to pending_review
    const rep1 = await app.request(`/api/admin/inspections/${insp1.id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'material_mismatch', reportNotes: 'عرض الصدر أصغر من المعلن' }),
    });
    expect(rep1.status).toBe(200);
    const rep1Json = (await rep1.json()) as { inspection: { feePayer: string } };
    expect(rep1Json.inspection.feePayer).toBe('seller');

    const dec1 = await app.request(`/api/inspections/${insp1.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerA.cookie },
      body: JSON.stringify({ action: 'decline' }),
    });
    expect(dec1.status).toBe(200);
    // Listing moved to pending_review until corrected
    expect((await app.request(`/api/listings/${listing.id}`)).status).toBe(404);

    // Re-approve corrected listing
    await app.request(`/api/admin/moderation/listings/${listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });

    // 3b. Decision window expiry frees item so Buyer B can buy
    const req2 = await app.request(`/api/listings/${listing.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerA.cookie },
      body: JSON.stringify({ variantId }),
    });
    const insp2Id = ((await req2.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${insp2Id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } });
    const rep2 = await app.request(`/api/admin/inspections/${insp2Id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'match', reportNotes: 'مطابق تماماً' }),
    });
    expect(((await rep2.json()) as { inspection: { feePayer: string } }).inspection.feePayer).toBe('requester');

    advanceMinutes(24 * 60 + 5);
    const expiredDec = await app.request(`/api/inspections/${insp2Id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerA.cookie },
      body: JSON.stringify({ action: 'proceed_to_checkout' }),
    });
    expect(expiredDec.status).toBe(410);

    // Now Buyer B can request & proceed through inspection to checkout
    const req3 = await app.request(`/api/listings/${listing.id}/inspections/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerB.cookie },
      body: JSON.stringify({ variantId }),
    });
    const insp3Id = ((await req3.json()) as { inspection: { id: string } }).inspection.id;
    await app.request(`/api/seller/inspections/${insp3Id}/confirm`, { method: 'POST', headers: { Cookie: seller.cookie } });
    await app.request(`/api/admin/inspections/${insp3Id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ finding: 'match', reportNotes: 'مطابق' }),
    });
    const proc3 = await app.request(`/api/inspections/${insp3Id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerB.cookie },
      body: JSON.stringify({ action: 'proceed_to_checkout', fulfillmentMethod: 'shop_pickup' }),
    });
    expect(proc3.status).toBe(200);
    const { checkoutSessionId } = (await proc3.json()) as { checkoutSessionId: string };
    const sub3 = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyerB.cookie },
    });
    expect(sub3.status).toBe(201);
  });

  it('verifies merchant variant discount, restricted chat, 24h offers, multi-seller cart, and listing renewal', async () => {
    const { app, bundle, advanceMinutes, advanceDays } = setupApp();
    const admin = await verifyUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const merchant = await verifyUser(app, '+970599444444', 'أبو عمر');
    bundle.db
      .update(users)
      .set({ isApprovedMerchant: true, shopName: 'محل عمر', merchantApplicationStatus: 'approved' })
      .where(eq(users.id, merchant.userId))
      .run();
    const seller2 = await verifyUser(app, '+970599555555', 'أم أحمد');
    const buyer = await verifyUser(app, '+970599666666', 'مشتري');

    // Merchant variant < 15% rejected even in simple mode (MVP #2 & #11)
    const badVarPhoto = await uploadSample(app, merchant.cookie);
    const badVarRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: merchant.cookie },
      body: JSON.stringify({
        sellerChannel: 'merchant',
        editorMode: 'simple',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'جاكيت محل',
        descriptionAr: 'جاكيت عرض',
        colorAr: 'أسود',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'new_with_tags',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 52, lengthCm: 66 },
        priceAgorot: 17000,
        regularPriceAgorot: 20000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [badVarPhoto],
        variants: [{ sizeLabel: 'L', colorAr: 'أسود', physicalStock: 1, variantPriceAgorot: 18500 }],
      }),
    });
    expect(badVarRes.status).toBe(400);

    const mListing = await createAndApproveListing(app, admin.cookie, merchant.cookie, {
      sellerChannel: 'merchant',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'jackets',
      titleAr: 'جاكيت عرض المحل',
      descriptionAr: 'عرض تصفية',
      colorAr: 'أسود',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'new_with_tags',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 52, lengthCm: 66 },
      priceAgorot: 17000,
      regularPriceAgorot: 20000,
      isNegotiable: true,
      privateMinPriceAgorot: 15000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'جنين',
      variants: [{ sizeLabel: 'M', colorAr: 'أسود', physicalStock: 2 }],
    });

    const pListing = await createAndApproveListing(app, admin.cookie, seller2.cookie, {
      sellerChannel: 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'shirts',
      titleAr: 'قميص شخصي',
      descriptionAr: 'قميص نظيف',
      colorAr: 'أزرق',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      noKnownDefects: true,
      defects: [],
      measurements: { chestWidthCm: 50, lengthCm: 68 },
      priceAgorot: 5000,
      fulfillmentOptions: ['shop_pickup'],
      area: 'قباطية',
    });

    // Restricted chat: block phone, allow measurement, restrict thread access (403 for 3rd party)
    const blockedChat = await app.request(`/api/listings/${mListing.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ kind: 'text', bodyAr: 'اتصل بي على ٠٥٩٩ ١٢٣ ٤٥٦' }),
    });
    expect(blockedChat.status).toBe(400);
    expect(bundle.db.select().from(blockedMessageAttempts).all()).toHaveLength(1);

    const okChat = await app.request(`/api/listings/${mListing.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ kind: 'text', bodyAr: 'هل طول الصدر ٥٢ سم؟' }),
    });
    expect(okChat.status).toBe(201);
    const { threadId } = (await okChat.json()) as { threadId: string };
    const thirdPartyThread = await app.request(`/api/threads/${threadId}/messages`, {
      headers: { Cookie: seller2.cookie },
    });
    expect(thirdPartyThread.status).toBe(403);

    // 24h offer: below private minimum silently rejected without disclosing floor
    const lowOfferRes = await app.request(`/api/listings/${mListing.id}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ variantId: mListing.variants[0]!.id, offeredPriceAgorot: 14000 }),
    });
    const lowOfferJson = (await lowOfferRes.json()) as { offer: { status: string }; noteAr: string };
    expect(lowOfferJson.offer.status).toBe('rejected');
    expect(lowOfferJson.noteAr).not.toContain('150');

    // Valid offer -> counter -> accept, plus expired offer check
    const staleOffer = (await (
      await app.request(`/api/listings/${mListing.id}/offers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ variantId: mListing.variants[0]!.id, offeredPriceAgorot: 15500 }),
      })
    ).json()) as { offer: { id: string } };
    const goodOffer = (await (
      await app.request(`/api/listings/${mListing.id}/offers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ variantId: mListing.variants[0]!.id, offeredPriceAgorot: 16000 }),
      })
    ).json()) as { offer: { id: string } };

    await app.request(`/api/offers/${goodOffer.offer.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: merchant.cookie },
      body: JSON.stringify({ action: 'counter', counterPriceAgorot: 16500 }),
    });
    await app.request(`/api/offers/${goodOffer.offer.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ action: 'accept' }),
    });

    // Multi-seller cart -> grouped checkout creates 2 separate orders sharing checkoutGroupId
    await app.request('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        listingId: mListing.id,
        variantId: mListing.variants[0]!.id,
        quantity: 1,
        offerId: goodOffer.offer.id,
      }),
    });
    await app.request('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        listingId: pListing.id,
        variantId: pListing.variants[0]!.id,
        quantity: 1,
      }),
    });

    const startGroup = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(startGroup.status).toBe(201);
    const { checkoutSessionId } = (await startGroup.json()) as { checkoutSessionId: string };
    const subGroup = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyer.cookie },
    });
    expect(subGroup.status).toBe(201);
    const subData = (await subGroup.json()) as {
      checkoutGroupId: string;
      orders: Array<{ sellerId: string; subtotalAgorot: number; commissionAgorot: number }>;
    };
    expect(subData.orders).toHaveLength(2);
    expect(subData.orders.find((o) => o.sellerId === merchant.userId)?.subtotalAgorot).toBe(16500);
    expect(subData.orders.find((o) => o.sellerId === seller2.userId)?.subtotalAgorot).toBe(5000);

    // Advance 25 hours: stale offer returns 410
    advanceMinutes(25 * 60);
    const expiredOfferRes = await app.request(`/api/offers/${staleOffer.offer.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: merchant.cookie },
      body: JSON.stringify({ action: 'accept' }),
    });
    expect(expiredOfferRes.status).toBe(410);

    // Advance 30 days: merchant listing expires (30d) while personal stays active (60d); re-auth after 30d session TTL & renew
    advanceDays(30);
    expect((await app.request(`/api/listings/${mListing.id}`)).status).toBe(404);
    expect((await app.request(`/api/listings/${pListing.id}`)).status).toBe(200);

    const merchantReauth = await verifyUser(app, '+970599444444', 'أبو عمر');
    const renewRes = await app.request(`/api/seller/listings/${mListing.id}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: merchantReauth.cookie },
      body: JSON.stringify({ confirmStockAvailable: true }),
    });
    expect(renewRes.status).toBe(200);
    expect((await app.request(`/api/listings/${mListing.id}`)).status).toBe(200);
  });
});
