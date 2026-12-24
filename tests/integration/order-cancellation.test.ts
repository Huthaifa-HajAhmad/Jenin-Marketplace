import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createApprovedTestListing, verifyTestUser, type IsolatedHandle } from './dv05b-test-helpers';
import { setupOrders } from './order-test-setup';

const PARCEL_FEE = 2000;
const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

/** One parcel from three sellers. `payer` is the order that carries the parcel's single delivery fee. */
async function parcel() {
  const base = await setupOrders(handles);
  const { app, bundle, order, send, admin, buyer, seller, seller2, advanceHours } = base;
  const sellers = [seller, seller2, await verifyTestUser(app, '+970599111005', 'بائع ثالث')];
  const { orders, checkoutGroupId } = await order('hub_delivery', sellers);
  const payer = orders.find((o) => o.quotedDeliveryFeeAgorot > 0)!;
  const [second, third] = orders.filter((o) => o.id !== payer.id);
  const fee = (id: string) => bundle.sqlite.prepare('SELECT quoted_delivery_fee_agorot FROM orders WHERE id=?').pluck().get(id);

  /** These orders reach the shop. The other sellers become late, so the buyer has to choose. */
  async function onlyArrived(...arrived: Array<{ id: string; sellerId: string }>) {
    for (const { id, sellerId } of arrived) {
      await send('POST', `seller/orders/${id}/confirm`, sellers.find((s) => s.userId === sellerId)!.cookie);
      expect((await send('POST', `admin/orders/${id}/arrive-hub`, admin.cookie)).status).toBe(200);
    }
    advanceHours(25);
  }
  const choose = async (choice: string, extra = {}) => {
    const res = await send('POST', `orders/groups/${checkoutGroupId}/delay-choice`, buyer.cookie, { choice, ...extra });
    expect(res.status).toBe(200);
  };
  const cancel = async (id: string) => expect((await send('POST', `orders/${id}/cancel`, buyer.cookie)).status).toBe(200);
  return { ...base, checkoutGroupId, payer, second: second!, third: third!, fee, onlyArrived, choose, cancel };
}
const SPLIT = { consentGiven: true, consentedExtraFeeAgorot: PARCEL_FEE };

describe('one delivery fee for each parcel that ships', () => {
  it('moves the fee when the order that carried it is cancelled', async () => {
    const { payer, second, third, fee, cancel } = await parcel();
    await cancel(payer.id);
    expect(fee(payer.id)).toBe(0);
    expect([fee(second.id), fee(third.id)].sort()).toEqual([0, PARCEL_FEE]);
  });

  it('keeps the fee when the buyer cancels every late order and one of them carried it', async () => {
    const { payer, second, third, fee, onlyArrived, choose } = await parcel();
    await onlyArrived(third);
    await choose('cancel_missing');
    expect([fee(payer.id), fee(second.id), fee(third.id)]).toEqual([0, 0, PARCEL_FEE]);
  });

  it('never charges the first parcel twice when a late order is cancelled after a split', async () => {
    const { payer, second, third, fee, onlyArrived, choose, cancel } = await parcel();
    await onlyArrived(payer, second);
    await choose('split_delivery', SPLIT);
    expect(fee(third.id)).toBe(PARCEL_FEE);
    await cancel(third.id);
    expect([fee(payer.id), fee(second.id)]).toEqual([PARCEL_FEE, 0]);
  });

  it('moves the second fee to the other order of the second parcel', async () => {
    const { payer, second, third, fee, onlyArrived, choose, cancel } = await parcel();
    await onlyArrived(payer);
    await choose('split_delivery', SPLIT);
    const [carrier, other] = fee(second.id) === PARCEL_FEE ? [second, third] : [third, second];
    await cancel(carrier.id);
    expect([fee(payer.id), fee(other.id)]).toEqual([PARCEL_FEE, PARCEL_FEE]);
  });

  it('adds no second fee to the late orders when one of them already carries it', async () => {
    const { bundle, checkoutGroupId, payer, second, third, fee, onlyArrived, choose } = await parcel();
    // Put the fee on the late order that the database lists last, so checking only the first one is not enough.
    const ids = bundle.sqlite.prepare('SELECT id FROM orders WHERE checkout_group_id=?').pluck().all(checkoutGroupId) as string[];
    const late = ids.filter((id) => id !== second.id);
    bundle.sqlite.prepare('UPDATE orders SET quoted_delivery_fee_agorot=0').run();
    bundle.sqlite.prepare('UPDATE orders SET quoted_delivery_fee_agorot=? WHERE id=?').run(PARCEL_FEE, late.at(-1));
    await onlyArrived(second);
    await choose('collect_available_now');
    expect(Number(fee(payer.id)) + Number(fee(third.id))).toBe(PARCEL_FEE);
    expect(fee(second.id)).toBe(0);
  });
});

describe('after a cancellation', () => {
  it('closes the parcel when nothing is left in it, so there is no decision to make', async () => {
    const { payer, second, third, checkoutGroupId, onlyArrived, cancel, read, buyer, bundle } = await parcel();
    await onlyArrived();
    const group = async () => (await read<{ group: { status: string } | null }>(`orders/groups/${checkoutGroupId}`, buyer.cookie)).group;
    bundle.sqlite.prepare("UPDATE consolidation_groups SET status='delayed_buyer_choice' WHERE checkout_group_id=?").run(checkoutGroupId);
    for (const { id } of [payer, second, third]) await cancel(id);
    expect((await group())?.status).not.toBe('delayed_buyer_choice');
  });

  it('refuses the buyer route to sellers and staff, who must give a reason', async () => {
    const { order, send, seller, admin, status } = await setupOrders(handles);
    const { orders: [first] } = await order('shop_pickup');
    expect((await send('POST', `orders/${first!.id}/cancel`, seller.cookie)).status).toBe(403);
    expect((await send('POST', `orders/${first!.id}/cancel`, admin.cookie)).status).toBe(403);
    expect(status(first!.id)).toBe('pending_seller_confirmation');
  });

  /** An order at a price the seller agreed to. */
  async function agreedOrder() {
    const base = await setupOrders(handles);
    const { app, bundle, send, submit, admin, seller, buyer } = base;
    const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطال للبيع', priceAgorot: 5000 });
    bundle.sqlite.prepare('UPDATE listings SET is_negotiable=1').run();
    const made = await send('POST', `listings/${item.listingId}/offers`, buyer.cookie, { variantId: item.variantId, offeredPriceAgorot: 4000 });
    const { offer } = (await made.json()) as { offer: { id: string } };
    expect((await send('POST', `offers/${offer.id}/respond`, seller.cookie, { action: 'accept' })).status).toBe(200);
    const start = () => send('POST', 'checkout/start', buyer.cookie, {
      fulfillmentMethod: 'shop_pickup', items: [{ ...item, quantity: 1, offerId: offer.id }],
    });
    const { checkoutSessionId } = (await (await start()).json()) as { checkoutSessionId: string };
    const { orders } = (await (await submit(checkoutSessionId)).json()) as { orders: Array<{ id: string }> };
    return { ...base, id: orders[0]!.id, start };
  }

  it('gives the buyer the agreed price back until its own deadline', async () => {
    const { id, start, send, buyer, advanceHours } = await agreedOrder();
    expect((await send('POST', `orders/${id}/cancel`, buyer.cookie)).status).toBe(200);
    const again = await start();
    expect(again.status).toBe(201);
    advanceHours(13);
    expect((await start()).status).toBe(410);
  });

  it('does not reopen the agreed price when the seller withdrew', async () => {
    const { id, start, send, seller } = await agreedOrder();
    expect((await send('POST', `seller/orders/${id}/cancel`, seller.cookie, { reason: 'القطعة تالفة' })).status).toBe(200);
    expect((await start()).status).toBe(409);
  });
});
