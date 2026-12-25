import { eq } from 'drizzle-orm';
import {
  ORDER_CLOSE_CAUSE_LABELS_AR,
  canStaffCloseOrder,
  type CancellationType,
  type OrderCloseCause,
} from '../../domain/orders/closing';
import { consolidationGroups, orders } from '../db/schema';
import type { CheckoutServiceDeps } from './checkout-helpers';
import type { DisputeActor } from './dispute-context';
import { recordBuyerReliabilityEvent } from './dispute-reliability';
import { evaluateConsolidationGroupStatus } from './fulfillment-consolidation';
import { moveParcelFee, ordersBeingCollected } from './parcel-fee';

type DbOrder = typeof orders.$inferSelect;

/**
 * The only place that ends an order without a sale: the item can be sold again and the order owes
 * nothing. Call it inside a transaction, after the matching rule in `domain/orders/closing.ts`.
 */
export function releaseAndCancelOrder(
  deps: Pick<CheckoutServiceDeps, 'db' | 'sqlite'>,
  orderId: string,
  closing: { type: CancellationType; reason: string; nowIso: string },
) {
  const { type, reason, nowIso } = closing;
  deps.sqlite
    .prepare(`UPDATE inventory_reservations SET status = 'released', updated_at = ? WHERE order_id = ? AND status = 'active'`)
    .run(nowIso, orderId);
  deps.db
    .update(orders)
    .set({
      status: 'cancelled',
      custodyStatus: 'cancelled',
      quotedDeliveryFeeAgorot: 0,
      cancelledAt: nowIso,
      cancellationType: type,
      cancelReason: reason,
      updatedAt: nowIso,
    })
    .where(eq(orders.id, orderId))
    .run();
}

function staffCancellationType(order: DbOrder, cause: OrderCloseCause): CancellationType {
  if (cause === 'no_show') return 'not_collected';
  return order.custodyStatus === 'with_seller' ? 'pre_custody_cancel' : 'shop_cancel';
}

/** Staff end an unpaid order in any stage, for example when nobody collected it. */
export function closeOrderByStaff(deps: CheckoutServiceDeps, staff: DisputeActor, orderId: string, cause: OrderCloseCause) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  return deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    if (ordersBeingCollected(deps.db, [orderId]).size > 0) {
      return { ok: false as const, status: 409 as const, error: 'تعذّر الإغلاق حتى تتم مراجعة تحصيل الطلب.' };
    }
    const group = deps.db.select({ expiresAt: consolidationGroups.collectionExpiresAt }).from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, order.checkoutGroupId)).get();
    const guard = canStaffCloseOrder(order, cause, { expiresAt: group?.expiresAt ?? null, nowIso });
    if (!guard.ok) return guard;

    const reason = ORDER_CLOSE_CAUSE_LABELS_AR[cause];
    releaseAndCancelOrder(deps, orderId, { type: staffCancellationType(order, cause), reason, nowIso });
    if (cause === 'no_show') {
      recordBuyerReliabilityEvent(deps, staff, {
        buyerId: order.buyerId, orderId, eventType: 'no_show', faultSource: 'buyer', notesAr: reason,
      });
    }
    moveParcelFee(deps.db, order, nowIso);
    evaluateConsolidationGroupStatus(deps.db, order.checkoutGroupId, now);
    return { ok: true as const, status: 'cancelled' as const };
  }).immediate();
}
