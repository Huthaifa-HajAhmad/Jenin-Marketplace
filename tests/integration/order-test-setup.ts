import { expect } from 'vitest';
import { createApprovedTestListing, createIsolatedNotificationApp, verifyTestUser, type IsolatedHandle } from './dv05b-test-helpers';

export const DELIVERY = { town: 'يعبد', landmark: 'الشارع الرئيسي، فوق صيدلية النور' };
export type Method = 'shop_pickup' | 'hub_delivery' | 'direct_courier';
export interface AdminOrder { id: string; buyerAlias: string; delivery: { town: string; landmark: string; phone: string } | null }

/** Two sellers, a buyer and an admin on their own database, with short ways to order and to look at the result. */
export async function setupOrders(handles: IsolatedHandle[]) {
  const { app, bundle, advanceHours } = createIsolatedNotificationApp(handles);
  const admin = await verifyTestUser(app, '+970599111001', 'مشرف');
  const seller = await verifyTestUser(app, '+970599111002', 'بائع');
  const seller2 = await verifyTestUser(app, '+970599111003', 'بائعة');
  const buyer = await verifyTestUser(app, '+970599111004', 'سلمى');
  bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
  const send = (method: string, route: string, cookie: string, body: unknown = {}) => app.request(`/api/${route}`, {
    method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const read = async <T>(route: string, cookie: string) => (await (await send('GET', route, cookie)).json()) as T;

  async function start(fulfillmentMethod: Method, owners = [seller]) {
    const items = [];
    for (const owner of owners) {
      const item = await createApprovedTestListing(app, admin.cookie, owner.cookie, {
        titleAr: 'بنطال للبيع', fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
      });
      items.push({ ...item, quantity: 1 });
    }
    const res = await send('POST', 'checkout/start', buyer.cookie, { fulfillmentMethod, items });
    return (await res.json()) as { checkoutSessionId: string; fulfillmentMethod: Method };
  }
  const submit = (sessionId: string, body: unknown = {}) => send('POST', `checkout/${sessionId}/submit`, buyer.cookie, body);
  async function order(method: Method, owners = [seller]) {
    const res = await submit((await start(method, owners)).checkoutSessionId, method === 'shop_pickup' ? {} : { delivery: DELIVERY });
    expect(res.status).toBe(201);
    return ((await res.json()) as { checkoutGroupId: string; orders: Array<{ id: string; sellerId: string; subtotalAgorot: number; quotedDeliveryFeeAgorot: number }> });
  }
  const adminOrders = async () => (await read<{ items: AdminOrder[] }>('admin/orders', admin.cookie)).items;
  const status = (id: string) => bundle.sqlite.prepare('SELECT status FROM orders WHERE id=?').pluck().get(id);
  return { app, bundle, advanceHours, admin, seller, seller2, buyer, send, read, start, submit, order, adminOrders, status };
}

export const PARCEL_FEE = 2000;
/** One parcel from three sellers. `payer` is the order that carries the parcel's single delivery fee. */
export async function setupParcel(handles: IsolatedHandle[]) {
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
export const SPLIT = { consentGiven: true, consentedExtraFeeAgorot: PARCEL_FEE };
