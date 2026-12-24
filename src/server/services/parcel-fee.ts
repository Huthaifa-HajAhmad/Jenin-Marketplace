import { and, eq, notInArray } from 'drizzle-orm';
import type { AppDb } from '../db/connection';
import { consolidationGroups, orders } from '../db/schema';

type DbOrder = typeof orders.$inferSelect;

/**
 * Orders that ship together share one delivery fee, stored on one of them. The order that already
 * has a fee keeps it and the others pay nothing. When none has one, the first order gets `feeAgorot`.
 */
export function chargeParcelOnce(db: AppDb, parcel: DbOrder[], feeAgorot: number, nowIso: string) {
  const carrier = parcel.find((order) => order.quotedDeliveryFeeAgorot > 0) ?? parcel[0];
  for (const order of parcel) {
    const fee = order === carrier ? order.quotedDeliveryFeeAgorot || feeAgorot : 0;
    if (fee === order.quotedDeliveryFeeAgorot) continue;
    db.update(orders).set({ quotedDeliveryFeeAgorot: fee, updatedAt: nowIso }).where(eq(orders.id, order.id)).run();
  }
}

/**
 * Gives the fee of a cancelled order to the orders that will still ship with it. Orders that
 * already went into an earlier parcel have their own fee, so they are left alone.
 */
export function moveParcelFee(db: AppDb, cancelled: DbOrder, nowIso: string) {
  if (cancelled.fulfillmentMethod !== 'hub_delivery' || cancelled.quotedDeliveryFeeAgorot === 0) return;
  const group = db.select({ dispatched: consolidationGroups.dispatchedOrderIdsJson }).from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, cancelled.checkoutGroupId)).get();
  const parcel = db.select().from(orders).where(and(
    eq(orders.checkoutGroupId, cancelled.checkoutGroupId),
    eq(orders.fulfillmentMethod, 'hub_delivery'),
    notInArray(orders.status, ['completed', 'cancelled']),
    notInArray(orders.custodyStatus, ['dispatched_courier']),
    notInArray(orders.id, JSON.parse(group?.dispatched ?? '[]') as string[]),
  )).all();
  if (parcel.length === 0) return;
  chargeParcelOnce(db, parcel, cancelled.quotedDeliveryFeeAgorot, nowIso);
  db.update(orders).set({ quotedDeliveryFeeAgorot: 0 }).where(eq(orders.id, cancelled.id)).run();
}
