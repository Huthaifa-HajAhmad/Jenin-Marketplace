import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, syncListingFts, type DatabaseBundle } from '../../src/server/db/connection';
import { listingPhotos, listings, listingVariants, users } from '../../src/server/db/schema';
import { seedDatabase } from '../../src/server/db/seed';
import { createApp } from '../../src/server/http/app';
import { normalizeArabicSearch } from '../../src/shared/arabic/normalize';

function populate({ db, sqlite }: DatabaseBundle, count: number) {
  const source = db.select().from(listings).where(eq(listings.id, 'lst_seed_dress_merchant')).get()!;
  const seller = db.select().from(users).where(eq(users.id, source.sellerId)).get()!;
  const variant = db.select().from(listingVariants).where(eq(listingVariants.listingId, source.id)).get()!;
  const photo = db.select().from(listingPhotos).where(eq(listingPhotos.listingId, source.id)).get()!;
  sqlite.transaction(() => {
    for (let i = 0; i < 25; i++) {
      db.insert(users).values({ ...seller, id: 'shop-' + i, phoneE164: '+970599800' + String(i).padStart(3, '0'),
        shopName: 'متجر ' + i, aliasName: 'تاجر ' + i }).run();
    }
    for (let i = 0; i < count; i++) {
      const id = 'item-' + i;
      const sellerId = 'shop-' + (i % 25);
      const titleAr = (i % 2 ? 'فستان شتوي ' : 'فستان صيفي ') + i;
      const normalizedText = normalizeArabicSearch(titleAr);
      db.insert(listings).values({ ...source, id, sellerId, titleAr, normalizedText }).run();
      db.insert(listingVariants).values({ ...variant, listingId: id, id: 'variant-' + i }).run();
      db.insert(listingPhotos).values({ ...photo, listingId: id, uploaderId: sellerId, id: 'photo-' + i }).run();
      syncListingFts(sqlite, id, normalizedText);
    }
  })();
}

async function measure(app: ReturnType<typeof createApp>, scenario: string, url: string, matches: number, samples: number) {
  const times: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const start = performance.now();
    const response = await app.request(url);
    const body = await response.json();
    if (i > 0) times.push(performance.now() - start);
    assert.equal(response.status, 200);
    if (scenario === 'detail') {
      assert.equal(body.listing.id, 'item-0');
    } else {
      assert.equal(body.total, matches);
      assert.equal(body.items.length, Math.min(matches, 40));
      for (const item of body.items) {
        assert.equal(item.listingType, 'sale');
        if (scenario === 'arabic-search') assert.match(item.titleAr, /صيفي/);
      }
    }
  }
  times.sort((a, b) => a - b);
  const percentile = (p: number) => Number(times[Math.ceil(samples * p) - 1]!.toFixed(2));
  return { scenario, matches, samples, medianMs: percentile(0.5), p95Ms: percentile(0.95) };
}

export async function benchmark(count: number, samples: number) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'jenin-performance-'));
  const bundle = openDatabase(path.join(root, 'jenin.db'));
  try {
    const imageStorage = new LocalDiskImageStorage(path.join(root, 'uploads'));
    await seedDatabase({ ...bundle, imageStorage });
    populate(bundle, count);
    const app = createApp({ ...bundle, imageStorage, otpProvider: new DevPhoneVerificationAdapter() });
    return [
      await measure(app, 'browse', '/api/listings', count + 3, samples),
      await measure(app, 'arabic-search', '/api/listings?q=صيفي', Math.ceil(count / 2), samples),
      await measure(app, 'detail', '/api/listings/item-0', 1, samples),
    ];
  } finally {
    bundle.sqlite.close();
    rmSync(root, { recursive: true, force: true });
  }
}
