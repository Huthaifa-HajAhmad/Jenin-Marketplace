import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { AppDb } from '../db/connection';
import { consolidationGroups, financialOperations, orders } from '../db/schema';

type DbOrder = typeof orders.$inferSelect;

/**
 * The orders whose payment staff started to record and that has no final result yet. A failed attempt
 * counts too, because staff still have to check whether the money was taken. Their amounts must not change.
 */
export function ordersBeingCollected(db: AppDb, orderIds: string[]) {
  const rows = db.select({ orderId: financialOperations.entityId }).from(financialOperations).where(and(
    eq(financialOperations.operationType, 'order_collection'),
    inArray(financialOperations.entityId, orderIds),
    inArray(financialOperations.status, ['pending', 'failed']),
  )).all();
  return new Set(rows.map((row) => row.orderId));
}

/**
 * Orders that ship together share one delivery fee, stored on one of them. The order that already
 * has a fee keeps it and the others pay nothing. When none has one, the first order gets `feeAgorot`.
 * An order whose payment is being recorded is never changed, so its fee is the one the parcel keeps.
 */
export function chargeParcelOnce(db: AppDb, parcel: DbOrder[], feeAgorot: number, nowIso: string) {
  const locked = ordersBeingCollected(db, parcel.map((order) => order.id));
  const open = parcel.filter((order) => !locked.has(order.id));
  const hasFee = (order: DbOrder) => order.quotedDeliveryFeeAgorot > 0;
  const carrier = parcel.find((order) => locked.has(order.id) && hasFee(order)) ?? open.find(hasFee) ?? open[0];
  for (const order of open) {
    const fee = order === carrier ? order.quotedDeliveryFeeAgorot || feeAgorot : 0;
    if (fee === order.quotedDeliveryFeeAgorot) continue;
    db.update(orders).set({ quotedDeliveryFeeAgorot: fee, updatedAt: nowIso }).where(eq(orders.id, order.id)).run();
  }
}

/** Orders that the buyer already chose to receive separately from the rest. */
function dispatchedOrderIds(db: AppDb, checkoutGroupId: string) {
  const group = db.select({ ids: consolidationGroups.dispatchedOrderIdsJson }).from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId)).get();
  return JSON.parse(group?.ids ?? '[]') as string[];
}

/**
 * Gives the fee of a cancelled order to the orders that will still ship with it. Orders that
 * already went into an earlier parcel have their own fee, so they are left alone.
 */
export function moveParcelFee(db: AppDb, cancelled: DbOrder, nowIso: string) {
  if (cancelled.fulfillmentMethod !== 'hub_delivery' || cancelled.quotedDeliveryFeeAgorot === 0) return;
  const parcel = db.select().from(orders).where(and(
    eq(orders.checkoutGroupId, cancelled.checkoutGroupId),
    eq(orders.fulfillmentMethod, 'hub_delivery'),
    notInArray(orders.status, ['completed', 'cancelled']),
    notInArray(orders.custodyStatus, ['dispatched_courier']),
    notInArray(orders.id, dispatchedOrderIds(db, cancelled.checkoutGroupId)),
  )).all();
  chargeParcelOnce(db, parcel, cancelled.quotedDeliveryFeeAgorot, nowIso);
}

/**
 * True while an order must wait at the shop for the rest of its parcel. An item the shop sells for its
 * owner is ready at once, but if it left alone, the others would ship later without a delivery fee.
 */
export function isParcelIncomplete(db: AppDb, order: DbOrder) {
  if (order.fulfillmentMethod !== 'hub_delivery' || dispatchedOrderIds(db, order.checkoutGroupId).includes(order.id)) return false;
  return db.select({ id: orders.id }).from(orders).where(and(
    eq(orders.checkoutGroupId, order.checkoutGroupId),
    eq(orders.fulfillmentMethod, 'hub_delivery'),
    eq(orders.custodyStatus, 'with_seller'),
    notInArray(orders.status, ['completed', 'cancelled']),
  )).get() !== undefined;
}
