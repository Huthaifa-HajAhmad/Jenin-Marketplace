import { expect, it, onTestFinished } from 'vitest';
import { createIsolatedNotificationApp, type IsolatedHandle } from './dv05b-test-helpers';
import { seedDatabase } from '../../src/server/db/seed';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { searchPublicListings } from '../../src/server/services/listing-search';
import { populate } from '../performance/marketplace';
import fs from 'node:fs';
import path from 'node:path';

it('keeps seller diversity across pages, full totals, photos and exact stock filters', async () => {
  const handles: IsolatedHandle[] = [];
  const { bundle } = createIsolatedNotificationApp(handles);
  const { sqlite } = bundle;
  const root = handles[0]!.tmpDir;
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await seedDatabase({ ...bundle, imageStorage: new LocalDiskImageStorage(path.join(root, 'uploads')) });
  populate(bundle, 8);
  sqlite.exec(`UPDATE listings SET seller_id='shop-0', seller_channel='merchant',
    created_at='2000-01-01T00:00:00Z' WHERE id LIKE 'item-%';
    UPDATE listings SET seller_id='shop-1' WHERE id='item-7';
    UPDATE listing_variants SET physical_stock=0 WHERE listing_id='item-6'`);
  const first = searchPublicListings(sqlite, { q: 'صيفي', limit: 2 });
  expect(first.total).toBe(3);
  expect(first.items.map(item => item.id)).toEqual(['item-0', 'item-2']);
  expect(first.items[1]?.photos[0]?.id).toBe('photo-2');
  expect(first.items[1]?.variants[0]?.id).toBe('variant-2');
  const catalog = (offset: number) => searchPublicListings(sqlite, { sellerChannel: 'merchant', offset, limit: 2 });
  expect(catalog(100)).toEqual({ items: [], total: 8 });
  expect(catalog(0).items.map(item => item.id)).toEqual(['lst_seed_dress_merchant', 'item-0']);
  expect(catalog(2).items.map(item => item.id)).toEqual(['item-1', 'item-7']);
  expect(catalog(4).items.map(item => item.id)).toEqual(['item-2', 'item-3']);
  expect(catalog(6).items.map(item => item.id)).toEqual(['item-4', 'item-5']);
  expect(searchPublicListings(sqlite, { q: 'صيفي', maxPriceAgorot: 10000 }).total).toBe(1);

  // The last page still counts, but its details must not be parsed on the first page.
  sqlite.exec("UPDATE listings SET measurements_json = 'invalid' WHERE id = 'item-5'");
  expect(catalog(0)).toMatchObject({ total: 8, items: [{ id: 'lst_seed_dress_merchant' }, { id: 'item-0' }] });
});
