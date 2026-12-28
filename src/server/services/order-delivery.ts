import { eq, inArray } from 'drizzle-orm';
import type { DeliveryDetails } from '../../shared/contracts/shop';
import type { AppDb } from '../db/connection';
import { deliveryDetails, users, type orders } from '../db/schema';

type DbOrder = typeof orders.$inferSelect;

export function saveDeliveryDetails(db: AppDb, checkoutSessionId: string, delivery: DeliveryDetails, nowIso: string) {
  db.insert(deliveryDetails).values({ checkoutSessionId, ...delivery, createdAt: nowIso }).run();
}

/** Staff need the address and a number to call only while the parcel still has to arrive. */
function needsDelivery(order: DbOrder) {
  return order.fulfillmentMethod !== 'shop_pickup' && order.status !== 'completed' && order.status !== 'cancelled';
}

/** Adds who ordered and, for an open delivery, where it goes. For staff screens only. */
export function withBuyerContact<T extends DbOrder>(db: AppDb, rows: T[]) {
  const buyers = new Map(
    db.select({ id: users.id, aliasName: users.aliasName, phone: users.phoneE164 }).from(users)
      .where(inArray(users.id, [...new Set(rows.map((o) => o.buyerId))])).all().map((u) => [u.id, u]),
  );
  return rows.map((order) => {
    const buyer = buyers.get(order.buyerId)!;
    const details = needsDelivery(order)
      ? db.select().from(deliveryDetails).where(eq(deliveryDetails.checkoutSessionId, order.checkoutSessionId)).get()
      : undefined;
    const accountPhone =
      buyer.phone.startsWith('deleted-') || buyer.phone.startsWith('unverified-') ? null : buyer.phone;
    return {
      ...order,
      buyerAlias: buyer.aliasName,
      delivery: details ? { town: details.town, landmark: details.landmark, phone: details.phone ?? accountPhone } : null,
    };
  });
}
