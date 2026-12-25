import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { runMaintenance } from '../../src/server/services/maintenance';
import type { IsolatedHandle } from './dv05b-test-helpers';
import { setupOrders, setupParcel } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

/** Runs the hourly job at this moment and returns the titles of all reminders the buyer has received. */
function reminderClock(bundle: IsolatedHandle['bundle'], startIso: string) {
  const imageStorage = new LocalDiskImageStorage(`${handles[0]!.tmpDir}/uploads`);
  return async (days: number) => {
    const now = new Date(Date.parse(startIso) + days * 24 * 60 * 60 * 1000);
    await runMaintenance({ ...bundle, imageStorage }, now);
    return bundle.sqlite.prepare(`SELECT title_ar FROM notification_events
      WHERE dedupe_key LIKE 'collection_reminder:%' AND delivery_status='delivered' ORDER BY created_at, rowid`).pluck().all();
  };
}

it('reminds the buyer without any staff action, and stops when the order is closed', async () => {
  const { order, send, seller, admin, bundle } = await setupOrders(handles);
  const { orders: [first] } = await order('shop_pickup');
  await send('POST', `seller/orders/${first!.id}/confirm`, seller.cookie);
  await send('POST', `admin/orders/${first!.id}/arrive-hub`, admin.cookie);
  const remindersAfter = reminderClock(bundle, '2026-12-10T10:00:00.000Z');

  expect(await remindersAfter(2)).toEqual([]);
  expect(await remindersAfter(3)).toHaveLength(1);
  expect(await remindersAfter(3.1)).toHaveLength(1);
  await send('POST', `admin/orders/${first!.id}/close`, admin.cookie, { cause: 'buyer_request' });
  expect(await remindersAfter(6)).toHaveLength(1);
});

it('reminds the buyer of the items at the shop while another seller is late', async () => {
  const { payer, onlyArrived, choose, bundle } = await setupParcel(handles);
  await onlyArrived(payer);
  await choose('collect_available_now');
  const { started } = bundle.sqlite.prepare('SELECT collection_started_at AS started FROM consolidation_groups').get() as { started: string };
  expect(await reminderClock(bundle, started)(3)).toHaveLength(1);
});
