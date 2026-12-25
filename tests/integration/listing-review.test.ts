import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { issueInvite, revokeInvite } from '../../src/server/services/invitations';
import { createApprovedTestListing, type IsolatedHandle } from './dv05b-test-helpers';
import { setupOrders } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function setup() {
  const base = await setupOrders(handles);
  const { app, admin, seller, send, bundle } = base;
  const list = (options: { managed?: boolean } = {}) =>
    createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطال للبيع', ...options });
  const row = (id: string) => bundle.sqlite.prepare('SELECT moderation_status, archive_reason, is_inspected FROM listings WHERE id=?').get(id);
  const edit = async (id: string, changes: object) => expect((await send('PATCH', `seller/listings/${id}`, seller.cookie, changes)).status).toBe(200);
  /** Forgets every staff decision, as if the seller had only published and withdrawn these listings. */
  const forgetReviews = () => bundle.sqlite.exec('DELETE FROM moderation_logs');
  return { ...base, list, row, edit, forgetReviews };
}

describe('the first listings of a seller are reviewed', () => {
  it('until staff really approved three of them', async () => {
    const { list, row, edit, forgetReviews, send, seller } = await setup();
    const listings = [await list(), await list(), await list()];
    forgetReviews();
    for (const { listingId } of listings.slice(1)) await send('POST', `seller/listings/${listingId}/archive`, seller.cookie);
    await edit(listings[0]!.listingId, { titleAr: 'شيء آخر تماماً' });
    expect(row(listings[0]!.listingId)).toMatchObject({ moderation_status: 'pending_review' });
  });
});

describe('an approved listing that is edited', () => {
  it('returns to review when it describes another item, but not for a new price or stock', async () => {
    const { list, row, edit } = await setup();
    const { listingId } = await list();
    await edit(listingId, { priceAgorot: 9000, physicalStock: 2, titleAr: 'بنطال للبيع' });
    expect(row(listingId)).toMatchObject({ moderation_status: 'active' });
    await edit(listingId, { titleAr: 'هاتف مستعمل' });
    expect(row(listingId)).toMatchObject({ moderation_status: 'pending_review' });
  });

  it('stays on sale for a trusted seller, without the inspected badge of the old description', async () => {
    const { list, row, edit, bundle } = await setup();
    const { listingId } = await list();
    await list();
    await list();
    bundle.sqlite.exec('UPDATE listings SET is_inspected=1; UPDATE listing_variants SET is_inspected=1;');
    await edit(listingId, { condition: 'worn_once' });
    expect(row(listingId)).toMatchObject({ moderation_status: 'active', is_inspected: 0 });
    expect(bundle.sqlite.prepare('SELECT is_inspected FROM listing_variants WHERE listing_id=?').pluck().get(listingId)).toBe(0);
  });

  it('is always checked again when the shop holds the item for its owner', async () => {
    const { list, row, edit, send, admin } = await setup();
    const { listingId } = await list({ managed: true });
    await edit(listingId, { descriptionAr: 'وصف جديد لا يعرفه المحل عن القطعة' });
    expect(row(listingId)).toMatchObject({ moderation_status: 'pending_review', is_inspected: 0 });
    // The item is already at the shop, so approving is enough and it is not received a second time.
    expect((await send('POST', `admin/moderation/listings/${listingId}/decision`, admin.cookie, { decision: 'approve' })).status).toBe(200);
  });
});

it('takes the listings of a removed member off sale', async () => {
  const { list, row, bundle, seller, app } = await setup();
  const { listingId } = await list();
  const { id } = issueInvite(bundle.sqlite);
  bundle.sqlite.prepare('UPDATE pilot_invitations SET user_id=? WHERE id=?').run(seller.userId, id);
  expect(revokeInvite(bundle.sqlite, id)).toBe(1);
  expect(row(listingId)).toMatchObject({ moderation_status: 'archived', archive_reason: 'member_removed' });
  const { items } = (await (await app.request('/api/listings')).json()) as { items: unknown[] };
  expect(items).toEqual([]);
});
