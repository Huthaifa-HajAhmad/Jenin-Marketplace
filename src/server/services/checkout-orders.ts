import { and, desc, eq, inArray } from 'drizzle-orm';
import { canCancelOrderBeforeCustody } from '../../domain/orders/state-machine';
import type { AppDb } from '../db/connection';
import { financialOperations, orderItems, orders } from '../db/schema';

import { type CheckoutServiceDeps } from './checkout-helpers';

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

export function cancelSellerOrder(
  deps: CheckoutServiceDeps,
  actorId: string,
  role: string,
  orderId: string,
  reason: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };

    const isStaff = role === 'staff' || role === 'admin';
    if (!isStaff && order.sellerId !== actorId && order.buyerId !== actorId) {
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

    const guard = canCancelOrderBeforeCustody({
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
