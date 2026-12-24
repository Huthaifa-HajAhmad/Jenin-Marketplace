import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { IsolatedHandle } from './dv05b-test-helpers';
import { PARCEL_FEE, SPLIT, setupOrders, setupParcel } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

type Bundle = IsolatedHandle['bundle'];

/** A payment that staff started to record and that still has no result. */
const startCollecting = (bundle: Bundle, id: string, amount: number, status = 'pending') =>
  bundle.sqlite.prepare(`INSERT INTO financial_operations (id, idempotency_key, operation_type, entity_id, status, amount_agorot, created_at)
    VALUES (?, ?, 'order_collection', ?, ?, ?, '2026-12-10T10:00:00.000Z')`).run(`op_${id}`, `key_${id}`, id, status, amount);

/** An item the shop sells for its owner is at the shop from the start, so its order is ready at once. */
const isAlreadyAtShop = (bundle: Bundle, id: string) =>
  bundle.sqlite.prepare("UPDATE orders SET status='ready_for_handover', custody_status='at_hub', confirmed_at=created_at WHERE id=?").run(id);

describe('an order whose payment is being recorded', () => {
  it.each(['pending', 'failed'])('keeps its fee when the parcel is settled (%s)', async (state) => {
    const { payer, second, third, fee, onlyArrived, choose, cancel, bundle } = await setupParcel(handles);
    // The order that is being paid is not the first in the list, so it is not picked by chance.
    const ids = bundle.sqlite.prepare('SELECT id FROM orders ORDER BY rowid').pluck().all() as string[];
    const [paid, late] = [payer, second, third].sort((a, b) => ids.indexOf(b.id) - ids.indexOf(a.id));
    const rest = [payer, second, third].find((o) => o !== paid && o !== late)!;
    await onlyArrived(paid!);
    await choose('split_delivery', SPLIT);
    startCollecting(bundle, paid!.id, 14000, state);
    bundle.sqlite.prepare('UPDATE orders SET quoted_delivery_fee_agorot=? WHERE id=?').run(PARCEL_FEE, late!.id);
    await onlyArrived(late!);
    await cancel(rest.id);
    expect([fee(paid!.id), fee(late!.id)]).toEqual([PARCEL_FEE, 0]);
  });

  it('is not cancelled as a late order', async () => {
    const { order, send, seller, buyer, status, advanceHours, bundle } = await setupOrders(handles);
    const { orders: [first], checkoutGroupId } = await order('direct_courier');
    await send('POST', `seller/orders/${first!.id}/confirm`, seller.cookie);
    startCollecting(bundle, first!.id, 14000);
    advanceHours(100);
    const choose = (choice: string) => send('POST', `orders/groups/${checkoutGroupId}/delay-choice`, buyer.cookie, { choice });
    expect((await choose('cancel_missing')).status).toBe(409);
    expect(status(first!.id)).toBe('confirmed_preparing');
    expect((await choose('wait')).status).toBe(200);
  });

  it('is not turned into a pickup', async () => {
    const { payer, checkoutGroupId, fee, send, buyer, bundle, advanceHours } = await setupParcel(handles);
    isAlreadyAtShop(bundle, payer.id);
    startCollecting(bundle, payer.id, 14000, 'failed');
    advanceHours(25);
    expect((await send('POST', `orders/groups/${checkoutGroupId}/delay-choice`, buyer.cookie, { choice: 'collect_available_now' })).status).toBe(409);
    expect(fee(payer.id)).toBe(PARCEL_FEE);
  });
});

describe('handing a parcel to the courier', () => {
  it('waits for the rest of the parcel unless the buyer chose separate shipping', async () => {
    const { payer, send, admin, bundle, advanceHours, choose, status } = await setupParcel(handles);
    isAlreadyAtShop(bundle, payer.id);
    const handOver = () => send('POST', `admin/orders/${payer.id}/handover`, admin.cookie, {
      custodian: 'courier', actualCollectedAgorot: payer.subtotalAgorot + PARCEL_FEE, deliveryFeeAgorot: PARCEL_FEE,
    });
    expect((await handOver()).status).toBe(409);
    advanceHours(25);
    await choose('split_delivery', SPLIT);
    expect((await handOver()).status).toBe(200);
    expect(status(payer.id)).toBe('completed');
  });
});
