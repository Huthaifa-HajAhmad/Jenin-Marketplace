import { and, eq, notInArray } from 'drizzle-orm';
import type { AppDb } from '../db/connection';
import { consolidationGroups, orders } from '../db/schema';

type DbOrder = typeof orders.$inferSelect;

/**
 * A combined parcel has one delivery fee, stored on one of its orders. When that order is
 * cancelled, the fee moves to another order that will ship in the same parcel. Orders that
 * already left in an earlier parcel have paid for their own delivery, so they never receive it.
 */
export function moveParcelFee(db: AppDb, cancelled: DbOrder, nowIso: string) {
  if (cancelled.fulfillmentMethod !== 'hub_delivery' || cancelled.quotedDeliveryFeeAgorot === 0) return;
  const group = db.select({ dispatched: consolidationGroups.dispatchedOrderIdsJson }).from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, cancelled.checkoutGroupId)).get();
  const dispatchedIds = JSON.parse(group?.dispatched ?? '[]') as string[];
  const [next, ...others] = db.select().from(orders).where(and(
    eq(orders.checkoutGroupId, cancelled.checkoutGroupId),
    eq(orders.fulfillmentMethod, 'hub_delivery'),
    notInArray(orders.status, ['completed', 'cancelled']),
    notInArray(orders.custodyStatus, ['dispatched_courier']),
    notInArray(orders.id, dispatchedIds),
  )).all();
  if (!next || [next, ...others].some((order) => order.quotedDeliveryFeeAgorot > 0)) return;
  db.update(orders).set({ quotedDeliveryFeeAgorot: cancelled.quotedDeliveryFeeAgorot, updatedAt: nowIso }).where(eq(orders.id, next.id)).run();
  db.update(orders).set({ quotedDeliveryFeeAgorot: 0 }).where(eq(orders.id, cancelled.id)).run();
}
