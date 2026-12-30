import { desc, eq, inArray } from 'drizzle-orm';
import { canBuyerCancelOrder, canCancelOrderBeforeCustody } from '../../domain/orders/closing';
import { canMarkReadyForCourier } from '../../domain/orders/state-machine';
import { parsePalestinePhone } from '../../shared/arabic/normalize';
import type { AppDb } from '../db/connection';
import { orderItems, orders, users } from '../db/schema';

import { releaseAcceptedOffer, type CheckoutServiceDeps } from './checkout-helpers';
import { evaluateConsolidationGroupStatus } from './fulfillment-consolidation';
import { releaseAndCancelOrder } from './order-closing';
import { moveParcelFee, ordersBeingCollected } from './parcel-fee';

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

export function markSellerOrderReadyForCourier(
  deps: CheckoutServiceDeps,
  sellerId: string,
  orderId: string,
  pickupPhone?: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    if (order.sellerId !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تحديث هذا الطلب.' };
    }
    const guard = canMarkReadyForCourier(order);
    if (!guard.ok) return guard;

    const seller = deps.db.select({ phoneE164: users.phoneE164 }).from(users).where(eq(users.id, sellerId)).get();
    const accountPhone =
      seller?.phoneE164 && !seller.phoneE164.startsWith('unverified-') && !seller.phoneE164.startsWith('deleted-')
        ? seller.phoneE164
        : null;

    let nextPickupPhone: string | undefined;
    if (pickupPhone?.trim()) {
      const parsed = parsePalestinePhone(pickupPhone.trim());
      if (!parsed) {
        return {
          ok: false as const,
          status: 400 as const,
          error: 'أدخل رقم هاتف فلسطيني صالحاً (+970 أو +972).',
        };
      }
      nextPickupPhone = parsed.e164;
    }

    const resolvedPhone = nextPickupPhone ?? order.sellerPickupPhone ?? accountPhone;
    if (!resolvedPhone) {
      return {
        ok: false as const,
        status: 400 as const,
        code: 'SELLER_PHONE_REQUIRED' as const,
        error: 'أدخل رقم هاتفك لتنسيق استلام المندوب.',
      };
    }

    deps.db
      .update(orders)
      .set({
        status: 'ready_for_handover',
        ...(nextPickupPhone ? { sellerPickupPhone: nextPickupPhone } : {}),
        updatedAt: nowIso,
      })
      .where(eq(orders.id, orderId))
      .run();

    return {
      ok: true as const,
      status: 'ready_for_handover' as const,
      hasPickupPhone: true as const,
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

    if (ordersBeingCollected(deps.db, [orderId]).size > 0) {
      return { ok: false as const, status: 409 as const, error: 'تعذّر الإلغاء حتى تتم مراجعة تحصيل الطلب.' };
    }

    const isBuyer = order.buyerId === actor.id && (actor.mustBeBuyer || !isStaffRole(actor.role));
    const guard = isBuyer ? canBuyerCancelOrder(order) : canCancelOrderBeforeCustody(order);
    if (!guard.ok) {
      return guard;
    }

    releaseAndCancelOrder(deps, orderId, {
      type: order.custodyStatus === 'with_seller' ? 'pre_custody_cancel' : 'shop_cancel', reason, nowIso,
    });

    // Staff often cancel for a seller who withdrew, so only the buyer's own cancellation gives the price back.
    if (isBuyer) releaseAcceptedOffer(deps.db, orderId, nowIso);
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
