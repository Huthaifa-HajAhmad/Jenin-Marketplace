import { eq } from 'drizzle-orm';
import { canDispatchToCourier } from '../../domain/orders/state-machine';
import { orders } from '../db/schema';
import type { FulfillmentServiceDeps } from './fulfillment-consolidation';
import { isParcelIncomplete } from './parcel-fee';

/** Staff marks an order handed to the courier company (`dispatched_courier`). */
export function dispatchOrderToCourier(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  orderId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };

    const guard = canDispatchToCourier(order);
    if (!guard.ok) return guard;

    if (isParcelIncomplete(deps.db, order)) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'بقية قطع هذا الطرد لم تصل بعد. انتظر وصولها، أو حتى يختار المشتري الشحن المنفصل.',
      };
    }

    deps.db
      .update(orders)
      .set({
        status: 'ready_for_handover',
        custodyStatus: 'dispatched_courier',
        updatedAt: nowIso,
      })
      .where(eq(orders.id, order.id))
      .run();

    return {
      ok: true as const,
      orderId: order.id,
      status: 'ready_for_handover' as const,
      custodyStatus: 'dispatched_courier' as const,
    };
  });

  return tx.immediate();
}
