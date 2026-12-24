import { and, desc, eq, inArray } from 'drizzle-orm';
import { canBuyerCancelOrder, canCancelOrderBeforeCustody } from '../../domain/orders/state-machine';
import type { AppDb } from '../db/connection';
import { financialOperations, offers, orderItems, orders } from '../db/schema';

import { type CheckoutServiceDeps } from './checkout-helpers';
import { evaluateConsolidationGroupStatus } from './fulfillment-consolidation';
import { moveParcelFee } from './parcel-fee';

export function confirmSellerOrder(deps: CheckoutServiceDeps, sellerId: string, orderId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    if (order.sellerId !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تأكيد هذا الطلب.' };
    }
    if (order.status !== 'pending_seller_confirmation') {
      return { ok: false as const, status: 409 as const, error: 'الطلب ليس بانتظار التأكيد.' };
    }

    const confirmedLate = nowIso > order.confirmByAt;

    deps.db
      .update(orders)
      .set({
        status: 'confirmed_preparing',
        confirmedAt: nowIso,
        confirmedLate,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, orderId))
      .run();

    return {
      ok: true as const,
      status: 'confirmed_preparing' as const,
      confirmedLate,
    };
  });

  return tx.immediate();
}

export interface CancelActor {
  id: string;
  role: string;
  /** True for the buyer's own cancel button, which nobody else may use, not even staff. */
  mustBeBuyer?: boolean;
}

const isStaffRole = (role: string) => role === 'staff' || role === 'admin';

function mayCancel(actor: CancelActor, order: typeof orders.$inferSelect) {
  if (actor.mustBeBuyer) return order.buyerId === actor.id;
  return isStaffRole(actor.role) || order.sellerId === actor.id || order.buyerId === actor.id;
}

/** Cancels an order for its seller, its buyer or staff, and returns the items to stock. */
export function cancelOrder(
  deps: CheckoutServiceDeps,
  actor: CancelActor,
  orderId: string,
  reason: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };

    if (!mayCancel(actor, order)) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية إلغاء هذا الطلب.' };
    }

    const collection = deps.db.select({ id: financialOperations.id }).from(financialOperations)
      .where(and(
        eq(financialOperations.operationType, 'order_collection'),
        eq(financialOperations.entityId, orderId),
        inArray(financialOperations.status, ['pending', 'failed']),
      )).get();
    if (collection) {
      return { ok: false as const, status: 409 as const, error: 'تعذّر الإلغاء حتى تتم مراجعة تحصيل الطلب.' };
    }

    const isBuyer = order.buyerId === actor.id && (actor.mustBeBuyer || !isStaffRole(actor.role));
    const guard = (isBuyer ? canBuyerCancelOrder : canCancelOrderBeforeCustody)({
      status: order.status,
      custodyStatus: order.custodyStatus,
      paymentStatus: order.paymentStatus,
      fulfillmentMethod: order.fulfillmentMethod,
      quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    });
    if (!guard.ok) {
      return guard;
    }

    deps.sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET status = 'released', updated_at = ?
         WHERE order_id = ? AND status = 'active'`,
      )
      .run(nowIso, orderId);

    deps.db
      .update(orders)
      .set({
        status: 'cancelled',
        custodyStatus: 'cancelled',
        cancelledAt: nowIso,
        cancellationType: 'pre_custody_cancel',
        cancelReason: reason,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, orderId))
      .run();

    // The buyer may order again at the agreed price until the offer's own deadline, unless the seller withdrew.
    if (order.sellerId !== actor.id) {
      deps.db.update(offers).set({ consumedByOrderId: null, consumedAt: null, updatedAt: nowIso })
        .where(eq(offers.consumedByOrderId, orderId)).run();
    }
    moveParcelFee(deps.db, order, nowIso);
    // The late seller may have been the only thing the rest of the parcel was waiting for.
    evaluateConsolidationGroupStatus(deps.db, order.checkoutGroupId, now);

    return { ok: true as const, status: 'cancelled' as const };
  });

  return tx.immediate();
}

function attachOrderItems(db: AppDb, orderRows: Array<typeof orders.$inferSelect>) {
  if (orderRows.length === 0) return [];
  const items = db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderRows.map((o) => o.id)))
    .all();

  const byOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const item of items) {
    const arr = byOrder.get(item.orderId) ?? [];
    arr.push(item);
    byOrder.set(item.orderId, arr);
  }

  return orderRows.map((o) => ({
    ...o,
    items: byOrder.get(o.id) ?? [],
  }));
}

export function listBuyerOrders(deps: CheckoutServiceDeps, buyerId: string) {
  const rows = deps.db
    .select()
    .from(orders)
    .where(eq(orders.buyerId, buyerId))
    .orderBy(desc(orders.createdAt))
    .all();
  return attachOrderItems(deps.db, rows);
}

export function listSellerOrders(deps: CheckoutServiceDeps, sellerId: string) {
  const rows = deps.db
    .select()
    .from(orders)
    .where(eq(orders.sellerId, sellerId))
    .orderBy(desc(orders.createdAt))
    .all();
  return attachOrderItems(deps.db, rows);
}
