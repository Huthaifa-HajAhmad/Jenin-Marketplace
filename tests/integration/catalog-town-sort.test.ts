import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { listings, listingVariants, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { evaluateSavedSearchMatches } from '../../src/server/services/saved-search-matcher';
import { verifyTestUser, type IsolatedHandle } from './dv05b-test-helpers';

function makeApp(handles: IsolatedHandle[]) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-catalog-town-sort-'));
  const bundle = openDatabase(path.join(tmpDir, 'test.db'));
  const imageStorage = new LocalDiskImageStorage(path.join(tmpDir, 'uploads'));
  const now = new Date('2026-12-10T10:00:00.000Z');
  const app = createApp({
    ...bundle,
    imageStorage,
    otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
    config: { inviteOnly: false },
    now: () => now,
  });
  handles.push({ bundle, tmpDir });
  return { app, bundle, now };
}

function seedListing(
  bundle: DatabaseBundle,
  opts: {
    id: string;
    sellerId: string;
    sellerChannel?: 'personal' | 'merchant';
    titleAr: string;
    area: string;
    priceAgorot: number;
    createdAt: string;
  },
) {
  bundle.db
    .insert(listings)
    .values({
      id: opts.id,
      sellerId: opts.sellerId,
      sellerChannel: opts.sellerChannel ?? 'personal',
      listingType: 'sale',
      serviceMode: 'self',
      category: 'jackets',
      titleAr: opts.titleAr,
      descriptionAr: 'وصف اختباري',
      colorAr: 'أسود',
      sizeLabel: 'M',
      sizeType: 'letter',
      condition: 'like_new',
      isSealed: false,
      noKnownDefects: true,
      defectsJson: '[]',
      measurementsJson: '{}',
      priceAgorot: opts.priceAgorot,
      feeRateBps: 500,
      expectedFeeAgorot: Math.round(opts.priceAgorot * 0.05),
      expectedProceedsAgorot: opts.priceAgorot - Math.round(opts.priceAgorot * 0.05),
      isNegotiable: false,
      fulfillmentOptionsJson: '["shop_pickup"]',
      area: opts.area,
      moderationStatus: 'active',
      isInspected: false,
      hasCatalogPhoto: false,
      normalizedText: opts.titleAr,
      expiresAt: '2027-02-01T00:00:00.000Z',
      createdAt: opts.createdAt,
      updatedAt: opts.createdAt,
    })
    .run();
  bundle.db
    .insert(listingVariants)
    .values({
      id: `var_${opts.id}`,
      listingId: opts.id,
      sizeLabel: 'M',
      colorAr: 'أسود',
      physicalStock: 2,
      isInspected: false,
      createdAt: opts.createdAt,
    })
    .run();
}

describe('catalog town normalization, server price sort, and saved search town match', () => {
  const handles: IsolatedHandle[] = [];

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  it('matches normalized towns and space-separated sub-areas without prefix false positives', async () => {
    const { app, bundle, now } = makeApp(handles);
    const seller = await verifyTestUser(app, '+970599400001', 'بائع');
    const buyer = await verifyTestUser(app, '+970599400002', 'مشتري');

    seedListing(bundle, {
      id: 'l_jenin_exact',
      sellerId: seller.userId,
      titleAr: 'جاكيت جنين',
      area: 'جنين',
      priceAgorot: 8000,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'l_jenin_center',
      sellerId: seller.userId,
      titleAr: 'جاكيت وسط البلد',
      area: 'جنين - وسط البلد',
      priceAgorot: 9000,
      createdAt: '2026-12-02T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'l_jenin_other_prefix',
      sellerId: seller.userId,
      titleAr: 'جاكيت اسم مشابه',
      area: 'جنينية',
      priceAgorot: 7000,
      createdAt: '2026-12-03T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'l_qabatiya',
      sellerId: seller.userId,
      titleAr: 'جاكيت قباطية',
      area: 'قباطية',
      priceAgorot: 10000,
      createdAt: '2026-12-04T10:00:00.000Z',
    });

    const jeninRes = await app.request(`/api/listings?area=${encodeURIComponent('جنين')}&limit=1&offset=0`);
    expect(jeninRes.status).toBe(200);
    const jeninPage1 = (await jeninRes.json()) as { total: number; items: Array<{ id: string }> };
    expect(jeninPage1.total).toBe(2);
    expect(jeninPage1.items.map((i) => i.id)).toEqual(['l_jenin_center']);

    const jeninPage2 = (await (
      await app.request(`/api/listings?area=${encodeURIComponent('جنين')}&limit=1&offset=1`)
    ).json()) as { total: number; items: Array<{ id: string }> };
    expect(jeninPage2.total).toBe(2);
    expect(jeninPage2.items.map((i) => i.id)).toEqual(['l_jenin_exact']);

    const qabatiyaRes = (await (
      await app.request(`/api/listings?area=${encodeURIComponent('قباطيه')}`)
    ).json()) as { total: number; items: Array<{ id: string }> };
    expect(qabatiyaRes.total).toBe(1);
    expect(qabatiyaRes.items.map((i) => i.id)).toEqual(['l_qabatiya']);

    // Saved search uses the exact same town matching rule.
    const ssJenin = (await (
      await app.request('/api/saved-searches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ area: 'جنين' }),
      })
    ).json()) as { savedSearch: { id: string } };
    const ssQabatiya = (await (
      await app.request('/api/saved-searches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ area: 'قباطيه' }),
      })
    ).json()) as { savedSearch: { id: string } };

    const jeninMatches = evaluateSavedSearchMatches(bundle.sqlite, now, { savedSearchId: ssJenin.savedSearch.id });
    expect(jeninMatches.matches.map((m) => m.listingId).sort()).toEqual(['l_jenin_center', 'l_jenin_exact']);

    const qabatiyaMatches = evaluateSavedSearchMatches(bundle.sqlite, now, { savedSearchId: ssQabatiya.savedSearch.id });
    expect(qabatiyaMatches.matches.map((m) => m.listingId)).toEqual(['l_qabatiya']);
  });

  it('sorts by price across all pages with a stable tie-breaker and rejects invalid sort values', async () => {
    const { app, bundle } = makeApp(handles);
    const shop = await verifyTestUser(app, '+970599500001', 'محل');
    bundle.db.update(users).set({ isApprovedMerchant: true, shopName: 'بوتيك' }).where(eq(users.id, shop.userId)).run();
    const other = await verifyTestUser(app, '+970599500002', 'بائع آخر');

    // Three items from the same shop at lowest prices ensure diversity swap does not break price order.
    seedListing(bundle, {
      id: 'p_50_old',
      sellerId: shop.userId,
      sellerChannel: 'merchant',
      titleAr: 'قطعة 50 قديمة',
      area: 'جنين',
      priceAgorot: 5000,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'p_50_new',
      sellerId: shop.userId,
      sellerChannel: 'merchant',
      titleAr: 'قطعة 50 جديدة',
      area: 'جنين',
      priceAgorot: 5000,
      createdAt: '2026-12-02T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'p_40',
      sellerId: shop.userId,
      sellerChannel: 'merchant',
      titleAr: 'قطعة 40',
      area: 'جنين',
      priceAgorot: 4000,
      createdAt: '2026-12-03T10:00:00.000Z',
    });
    seedListing(bundle, {
      id: 'p_120',
      sellerId: other.userId,
      sellerChannel: 'personal',
      titleAr: 'قطعة 120',
      area: 'جنين',
      priceAgorot: 12000,
      createdAt: '2026-12-04T10:00:00.000Z',
    });

    const ascPage1 = (await (
      await app.request('/api/listings?sort=price_asc&limit=2&offset=0')
    ).json()) as { total: number; items: Array<{ id: string }> };
    const ascPage2 = (await (
      await app.request('/api/listings?sort=price_asc&limit=2&offset=2')
    ).json()) as { total: number; items: Array<{ id: string }> };

    expect(ascPage1.total).toBe(4);
    expect([...ascPage1.items, ...ascPage2.items].map((i) => i.id)).toEqual([
      'p_40',
      'p_50_new',
      'p_50_old',
      'p_120',
    ]);

    const descPage1 = (await (
      await app.request('/api/listings?sort=price_desc&limit=2&offset=0')
    ).json()) as { total: number; items: Array<{ id: string }> };
    const descPage2 = (await (
      await app.request('/api/listings?sort=price_desc&limit=2&offset=2')
    ).json()) as { total: number; items: Array<{ id: string }> };

    expect(descPage1.total).toBe(4);
    expect([...descPage1.items, ...descPage2.items].map((i) => i.id)).toEqual([
      'p_120',
      'p_50_new',
      'p_50_old',
      'p_40',
    ]);

    const badSort = await app.request('/api/listings?sort=random');
    expect(badSort.status).toBe(400);
  });
});
