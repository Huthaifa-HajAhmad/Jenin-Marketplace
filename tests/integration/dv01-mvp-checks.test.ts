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

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) throw new Error('Expected set-cookie header');
  const firstPart = setCookie.split(';')[0];
  if (!firstPart) throw new Error('Empty set-cookie header');
  return firstPart;
}

async function createSampleJpeg(withGpsExif = false): Promise<Buffer> {
  const base = sharp({
    create: {
      width: 120,
      height: 160,
      channels: 3,
      background: { r: 41, g: 91, b: 66 },
    },
  }).jpeg({ quality: 90 });

  if (!withGpsExif) {
    return base.toBuffer();
  }

  return base
    .withExif({
      IFD0: {
        Make: 'JeninCam',
        Model: 'SecretPhoneModel',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '32/1 27/1 39/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '35/1 18/1 0/1',
      },
    })
    .toBuffer();
}

describe('DV-01 Integration: MVP Checks #1, #2, #9, #11, Moderation, EXIF Stripping & OG Tags', () => {
  const cleanupHandles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupTestApp() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv01-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));
    const imageStorage = new LocalDiskImageStorage(path.join(tmpDir, 'uploads'));
    const otpProvider = new DevPhoneVerificationAdapter({ isProduction: false });
    const app = createApp({
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider,
      imageStorage,
    });
    cleanupHandles.push({ bundle, tmpDir });
    return { app, bundle, imageStorage, tmpDir };
  }

  afterEach(() => {
    while (cleanupHandles.length > 0) {
      const item = cleanupHandles.pop()!;
      item.bundle.sqlite.close();
      fs.rmSync(item.tmpDir, { recursive: true, force: true });
    }
  });

  async function verifyPhoneUser(
    app: ReturnType<typeof createApp>,
    phone: string,
    aliasName: string,
  ): Promise<{ cookie: string; userId: string }> {
    const otpRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    expect(otpRes.status).toBe(200);
    const otpJson = (await otpRes.json()) as { devCode: string };

    const arabicDigitsCode = otpJson.devCode.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
    const verifyRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        code: arabicDigitsCode,
        aliasName,
        area: 'جنين',
        isAdultConfirmed: true,
      }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as { user: { id: string } };
    return {
      cookie: extractSessionCookie(verifyRes),
      userId: verifyJson.user.id,
    };
  }

  async function uploadPhoto(app: ReturnType<typeof createApp>, cookie: string, buffer: Buffer) {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(buffer)], 'garment.jpg', { type: 'image/jpeg' }));
    const res = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { photoId: string; displayUrl: string; thumbUrl: string };
  }

  it('refuses DevPhoneVerificationAdapter when isProduction is true', () => {
    expect(() => new DevPhoneVerificationAdapter({ isProduction: true })).toThrow();
  });

  it('strips EXIF and GPS metadata from uploaded garment photos', async () => {
    const { app } = setupTestApp();
    const { cookie } = await verifyPhoneUser(app, '+970599100200', 'سارة');

    const jpegWithGps = await createSampleJpeg(true);
    const beforeMeta = await sharp(jpegWithGps).metadata();
    expect(beforeMeta.exif).toBeDefined();
    expect(jpegWithGps.includes(Buffer.from('JeninCam'))).toBe(true);

    const uploaded = await uploadPhoto(app, cookie, jpegWithGps);

    expect((await app.request(uploaded.displayUrl)).status).toBe(404);
    const displayRes = await app.request(uploaded.displayUrl, { headers: { Cookie: cookie } });
    expect(displayRes.status).toBe(200);
    // The uploader may still choose to donate this garment.
    expect(displayRes.headers.get('cache-control')).toContain('no-store');
    const displayBuf = Buffer.from(await displayRes.arrayBuffer());
    const displayMeta = await sharp(displayBuf).metadata();
    expect(displayMeta.format).toBe('webp');
    expect(displayMeta.exif).toBeUndefined();
    expect(displayMeta.iptc).toBeUndefined();
    expect(displayMeta.xmp).toBeUndefined();
    expect(displayBuf.includes(Buffer.from('JeninCam'))).toBe(false);

    const thumbRes = await app.request(uploaded.thumbUrl, { headers: { Cookie: cookie } });
    expect(thumbRes.status).toBe(200);
    const thumbBuf = Buffer.from(await thumbRes.arrayBuffer());
    const thumbMeta = await sharp(thumbBuf).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(thumbMeta.exif).toBeUndefined();
  });

  it('verifies MVP Check #1 (guest synonym search + phone verification gate) and graduated moderation', async () => {
    const { app, bundle } = setupTestApp();

    // Unverified guest is blocked (403) from creating listings, uploading, or reporting
    const guestPostRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(guestPostRes.status).toBe(403);

    const guestUploadRes = await app.request('/api/uploads/garment-photo', { method: 'POST' });
    expect(guestUploadRes.status).toBe(403);

    const admin = await verifyPhoneUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();

    const seller = await verifyPhoneUser(app, '٠٥٩٩٢٢٢٣٣٣', 'هبة - يعبد');
    const sampleBuf = await createSampleJpeg(false);
    const p1 = await uploadPhoto(app, seller.cookie, sampleBuf);

    // First listing starts in pending_review and is hidden from guests
    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'trousers',
        titleAr: 'بنطلون جينز أزرق كلاسيكي',
        descriptionAr: 'بنطلون جينز بحالة ممتازة غير معدل.',
        colorAr: 'أزرق',
        sizeLabel: '38',
        sizeType: 'eu',
        condition: 'excellent',
        noKnownDefects: true,
        defects: [],
        measurements: { waistCm: 39, inseamCm: 76 },
        priceAgorot: 7500,
        fulfillmentOptions: ['shop_pickup'],
        area: 'يعبد',
        photoIds: [p1.photoId],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      listing: { id: string };
      moderationStatus: string;
    };
    expect(created.moderationStatus).toBe('pending_review');

    // Guest cannot see pending_review listing
    const guestBeforeApproval = await app.request(`/api/listings/${created.listing.id}`);
    expect(guestBeforeApproval.status).toBe(404);

    // Non-staff gets 403 on admin endpoint
    const nonAdminRes = await app.request('/api/admin/moderation/listings', {
      headers: { Cookie: seller.cookie },
    });
    expect(nonAdminRes.status).toBe(403);

    // Admin approves and marks inspected
    const approveRes = await app.request(`/api/admin/moderation/listings/${created.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve', markInspected: true }),
    });
    expect(approveRes.status).toBe(200);

    // Guest searches using Arabic synonym "بنطال" and finds "بنطلون جينز"
    const searchRes = await app.request(`/api/listings?q=${encodeURIComponent('بنطال')}`);
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      items: Array<{ id: string; isInspected: boolean; seller: { isVerifiedMerchant: boolean } }>;
      total: number;
    };
    expect(searchJson.total).toBe(1);
    expect(searchJson.items[0]?.id).toBe(created.listing.id);
    expect(searchJson.items[0]?.isInspected).toBe(true);
    expect(searchJson.items[0]?.seller.isVerifiedMerchant).toBe(false);

    // Guest reporting requires verified phone (403)
    const guestReportRes = await app.request(`/api/listings/${created.listing.id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'other', details: 'بلاغ زائر' }),
    });
    expect(guestReportRes.status).toBe(403);

    // Open Graph link preview works for WhatsApp/Facebook crawlers
    const ogRes = await app.request(`/items/${created.listing.id}`, {
      headers: { Accept: 'text/html' },
    });
    expect(ogRes.status).toBe(200);
    const ogHtml = await ogRes.text();
    expect(ogHtml).toContain('property="og:title"');
    expect(ogHtml).toContain('بنطلون جينز أزرق كلاسيكي');
  });

  it('verifies MVP Checks #2, #9, and #11 (merchant discount >=15%, privacy, shop owner personal vs merchant stock)', async () => {
    const { app, bundle } = setupTestApp();
    const admin = await verifyPhoneUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();

    // Verify +972 user applying as merchant
    const shopOwner = await verifyPhoneUser(app, '+972521112233', 'أبو طارق');
    const appRes = await app.request('/api/auth/merchant-application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: shopOwner.cookie },
      body: JSON.stringify({
        shopName: 'معرض طارق للملابس',
        area: 'جنين',
        proofNote: 'سجل تجاري رقم 1234 في شارع فيصل',
      }),
    });
    expect(appRes.status).toBe(200);

    const sampleBuf = await createSampleJpeg(false);
    const photoValidMerchant = await uploadPhoto(app, shopOwner.cookie, sampleBuf);
    const photoInvalidMerchant = await uploadPhoto(app, shopOwner.cookie, sampleBuf);
    const photoPersonal = await uploadPhoto(app, shopOwner.cookie, sampleBuf);

    const publishShopStock = () => app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: shopOwner.cookie },
      body: JSON.stringify({
        sellerChannel: 'merchant',
        editorMode: 'simple',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'dresses',
        titleAr: 'فستان عرض مقبول',
        descriptionAr: 'فستان محل بخصم ١٥٪ مطابق للشروط.',
        colorAr: 'أخضر',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'new_with_tags',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 45, waistCm: 37, lengthCm: 138 },
        priceAgorot: 17000,
        regularPriceAgorot: 20000,
        privateMinPriceAgorot: 16000,
        isNegotiable: true,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoValidMerchant.photoId],
      }),
    });
    const pending = await publishShopStock();
    expect(pending.status).toBe(400);
    expect(await pending.text()).toContain('اعتماد حساب التاجر');

    const approveShop = await app.request(`/api/admin/merchants/${shopOwner.userId}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(approveShop.status).toBe(200);

    // MVP #2 + #11: ₪200 -> ₪180 rejected EVEN in simple mode
    const badDiscountRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: shopOwner.cookie },
      body: JSON.stringify({
        sellerChannel: 'merchant',
        editorMode: 'simple',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'dresses',
        titleAr: 'فستان عرض مرفوض',
        descriptionAr: 'فستان محل بخصم ١٠٪ فقط.',
        colorAr: 'أحمر',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'new_with_tags',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 45, waistCm: 37, lengthCm: 138 },
        priceAgorot: 18000,
        regularPriceAgorot: 20000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoInvalidMerchant.photoId],
      }),
    });
    expect(badDiscountRes.status).toBe(400);

    // MVP #2: ₪200 -> ₪170 accepted with ₪161.50 seller proceeds
    const goodMerchantRes = await publishShopStock();
    expect(goodMerchantRes.status).toBe(201);
    const merchantCreated = (await goodMerchantRes.json()) as {
      listing: { id: string };
      pricingSummary: { feeAgorot: number; expectedProceedsAgorot: number; discountPct: number };
    };
    expect(merchantCreated.pricingSummary.feeAgorot).toBe(850);
    expect(merchantCreated.pricingSummary.expectedProceedsAgorot).toBe(16150);
    expect(merchantCreated.pricingSummary.discountPct).toBe(15);

    // MVP #11: Same shop owner posts personal jacket under individual rules (no discount required)
    const personalByMerchantRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: shopOwner.cookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        editorMode: 'simple',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'جاكيت شخصي لصاحب المحل',
        descriptionAr: 'ملبوس مرة واحدة، بيع شخصي خارج مخزون المحل.',
        colorAr: 'بني',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'worn_once',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 54, lengthCm: 67 },
        priceAgorot: 9000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoPersonal.photoId],
      }),
    });
    expect(personalByMerchantRes.status).toBe(201);
    const personalCreated = (await personalByMerchantRes.json()) as {
      listing: { id: string };
      pricingSummary: { expiryDays: number };
    };
    expect(personalCreated.pricingSummary.expiryDays).toBe(60);

    // Admin approves both listings
    await app.request(`/api/admin/moderation/listings/${merchantCreated.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve', markInspected: false }),
    });
    await app.request(`/api/admin/moderation/listings/${personalCreated.listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve', markInspected: false }),
    });

    // MVP #9 & #11: Public responses separate merchant vs personal and strip private PII
    const pubMerchant = (await (await app.request(`/api/listings/${merchantCreated.listing.id}`)).json()) as {
      listing: Record<string, unknown> & {
        isInspected: boolean;
        sellerChannel: string;
        seller: Record<string, unknown>;
      };
    };
    expect(pubMerchant.listing.sellerChannel).toBe('merchant');
    expect(pubMerchant.listing.seller.displayName).toBe('معرض طارق للملابس');
    expect(pubMerchant.listing.seller.isVerifiedMerchant).toBe(true);
    expect(pubMerchant.listing.isInspected).toBe(false);
    expect(pubMerchant.listing.privateMinPriceAgorot).toBeUndefined();
    expect(pubMerchant.listing.seller.phoneE164).toBeUndefined();
    expect(pubMerchant.listing.seller.merchantProofNote).toBeUndefined();

    const pubPersonal = (await (await app.request(`/api/listings/${personalCreated.listing.id}`)).json()) as {
      listing: {
        sellerChannel: string;
        seller: { displayName: string; isVerifiedMerchant: boolean };
      };
    };
    expect(pubPersonal.listing.sellerChannel).toBe('personal');
    expect(pubPersonal.listing.seller.displayName).toBe('أبو طارق');
    expect(pubPersonal.listing.seller.isVerifiedMerchant).toBe(false);
  });
});
