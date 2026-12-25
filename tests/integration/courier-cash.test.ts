import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import type { IsolatedHandle } from './dv05b-test-helpers';
import { PARCEL_FEE, setupOrders } from './order-test-setup';

const handles: IsolatedHandle[] = [];
afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

it('keeps the courier\'s money in view until it reaches the shop, and counts it once', async () => {
  const { order, send, read, admin, seller, buyer, advanceHours } = await setupOrders(handles);
  const { orders: [first] } = await order('hub_delivery');
  const id = first!.id;
  await send('POST', `seller/orders/${id}/confirm`, seller.cookie);
  await send('POST', `admin/orders/${id}/arrive-hub`, admin.cookie);
  const total = 12000 + PARCEL_FEE;
  expect((await send('POST', `admin/orders/${id}/handover`, admin.cookie, {
    custodian: 'courier', actualCollectedAgorot: total, deliveryFeeAgorot: PARCEL_FEE,
  })).status).toBe(200);

  const waiting = async () => (await read<{ items: unknown[] }>('admin/courier-cash', admin.cookie)).items;
  const custody = async () => {
    const { reports: { cash_settlement_reconciliation: cash } } = await read<{ reports: { cash_settlement_reconciliation: {
      byCustodian: Array<{ custodian: string; actualAgorot: number }>; actualCashAgorot: number;
    } } }>('admin/staff-reports', admin.cookie);
    return { total: cash.actualCashAgorot, ...Object.fromEntries(cash.byCustodian.map((c) => [c.custodian, c.actualAgorot])) };
  };
  expect(await waiting()).toEqual([
    { orderId: id, titleAr: 'بنطال للبيع', buyerAlias: 'سلمى', amountAgorot: total, collectedAt: '2026-12-10T10:00:00.000Z' },
  ]);
  expect(await custody()).toEqual({ total, courier: total });
  // The seller never waits for the courier.
  advanceHours(25);
  expect((await send('POST', 'admin/settlements/run-weekly', admin.cookie, { sellerId: seller.userId })).status).toBe(201);

  const remit = (cookie: string) => send('POST', `admin/orders/${id}/courier-remittance`, cookie);
  expect((await remit(buyer.cookie)).status).toBe(403);
  expect((await remit(admin.cookie)).status).toBe(200);
  expect((await remit(admin.cookie)).status).toBe(409);
  expect(await waiting()).toEqual([]);
  expect(await custody()).toEqual({ total, courier: 0, shop: total });
});
