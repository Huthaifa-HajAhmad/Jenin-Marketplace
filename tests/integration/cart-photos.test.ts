import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import {
  createApprovedTestListing,
  createIsolatedNotificationApp,
  verifyTestUser,
  type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];

afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

it('sends the cover photo of every cart item, or null when it has none', async () => {
  const { app, bundle } = createIsolatedNotificationApp(handles);
  const admin = await verifyTestUser(app, '+970599111001', 'إدارة');
  bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
  const seller = await verifyTestUser(app, '+970599111002', 'بائعة');
  const buyer = await verifyTestUser(app, '+970599111003', 'مشترية');
  const listing = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'قطعة مصوّرة' });

  // The cover is the photo with the lowest sort order, even when it was saved last.
  bundle.sqlite.prepare('UPDATE listing_photos SET sort_order = 1 WHERE listing_id = ?').run(listing.listingId);
  bundle.sqlite.prepare(`INSERT INTO listing_photos
    (id, uploader_id, listing_id, display_key, thumb_key, width, height, sort_order, created_at)
    VALUES ('pho_cover', ?, ?, 'cover-display.webp', 'cover-thumb.webp', 600, 750, 0, '2026-12-10T10:00:00.000Z')`)
    .run(seller.userId, listing.listingId);

  const added = await app.request('/api/cart/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
    body: JSON.stringify({ listingId: listing.listingId, variantId: listing.variantId, quantity: 1 }),
  });
  expect(added.ok).toBe(true);
  const thumbUrl = async () => {
    const response = await app.request('/api/cart', { headers: { Cookie: buyer.cookie } });
    const { groups } = await response.json() as { groups: Array<{ items: Array<{ thumbUrl: string | null }> }> };
    return groups[0]!.items[0]!.thumbUrl;
  };
  expect(await thumbUrl()).toBe('/uploads/cover-thumb.webp');
  bundle.sqlite.prepare('DELETE FROM listing_photos WHERE listing_id = ?').run(listing.listingId);
  expect(await thumbUrl()).toBeNull();
});
