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

export function populate({ db, sqlite }: DatabaseBundle, count: number) {
  const templates = ['lst_seed_dress_merchant', 'lst_seed_jacket_personal_of_merchant'].map(id => ({
    source: db.select().from(listings).where(eq(listings.id, id)).get()!,
    variant: db.select().from(listingVariants).where(eq(listingVariants.listingId, id)).get()!,
    photo: db.select().from(listingPhotos).where(eq(listingPhotos.listingId, id)).get()!,
  }));
  const seller = db.select().from(users).where(eq(users.id, templates[0]!.source.sellerId)).get()!;
  sqlite.transaction(() => {
    for (let i = 0; i < 25; i++) {
      db.insert(users).values({ ...seller, id: 'shop-' + i, phoneE164: '+970599800' + String(i).padStart(3, '0'),
        shopName: 'متجر ' + i, aliasName: 'تاجر ' + i }).run();
    }
    for (let i = 0; i < count; i++) {
      const id = 'item-' + i;
      const sellerId = 'shop-' + (i % 25);
      const { source, variant, photo } = templates[Math.floor(i / 2) % templates.length]!;
      const titleAr = source.titleAr + (i % 2 ? ' شتوي ' : ' صيفي ') + i;
      const normalizedText = normalizeArabicSearch(titleAr + ' ' + source.normalizedText);
      db.insert(listings).values({ ...source, id, sellerId, titleAr, normalizedText }).run();
      db.insert(listingVariants).values({ ...variant, listingId: id, id: 'variant-' + i }).run();
      db.insert(listingPhotos).values({ ...photo, listingId: id, uploaderId: sellerId, id: 'photo-' + i }).run();
      syncListingFts(sqlite, id, normalizedText);
    }
  })();
}

export function summarize(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  const median = (sorted[Math.floor(mid)]! + sorted[Math.ceil(mid)]!) / 2;
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!;
  return { medianMs: Number(median.toFixed(2)), p95Ms: Number(p95.toFixed(2)) };
}

type Scenario = { name: string; url: string; matches: number };

async function request(app: ReturnType<typeof createApp>, scenario: Scenario) {
  const response = await app.request(scenario.url);
  assert.equal(response.status, 200);
  const body = await response.json();
  if (scenario.name === 'detail') {
    assert.equal(body.listing.id, 'item-0');
    return;
  }
  assert.equal(body.total, scenario.matches);
  assert.equal(body.items.length, Math.min(scenario.matches, 40));
  for (const item of body.items) {
    assert.equal(item.listingType, 'sale');
    if (scenario.name === 'arabic-search') assert.match(item.titleAr, /صيفي/);
  }
}

async function measure(app: ReturnType<typeof createApp>, group: Scenario[], samples: number) {
  const times: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const start = performance.now();
    await Promise.all(group.map(scenario => request(app, scenario)));
    if (i > 0) times.push(performance.now() - start);
  }
  const single = group.length === 1 ? group[0] : undefined;
  return { scenario: single?.name ?? 'mixed-batch', matches: single?.matches ?? null, samples, ...summarize(times) };
}

export async function benchmark(count: number, samples: number) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'jenin-performance-'));
  let bundle: DatabaseBundle | undefined;
  try {
    bundle = openDatabase(path.join(root, 'jenin.db'));
    const imageStorage = new LocalDiskImageStorage(path.join(root, 'uploads'));
    await seedDatabase({ ...bundle, imageStorage });
    populate(bundle, count);
    const app = createApp({ ...bundle, imageStorage, otpProvider: new DevPhoneVerificationAdapter() });
    const scenarios = [
      { name: 'browse', url: '/api/listings', matches: count + 3 },
      { name: 'arabic-search', url: '/api/listings?q=صيفي', matches: Math.ceil(count / 2) },
      { name: 'detail', url: '/api/listings/item-0', matches: 1 },
    ];
    const results = [];
    for (const scenario of scenarios) results.push(await measure(app, [scenario], samples));
    results.push(await measure(app, scenarios, samples));
    return results;
  } finally {
    bundle?.sqlite.close();
    rmSync(root, { recursive: true, force: true });
  }
}
