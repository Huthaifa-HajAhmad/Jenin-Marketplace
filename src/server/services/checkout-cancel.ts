import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { checkoutSessions, inspectionRequests, inventoryReservations } from '../db/schema';
import { expireStaleHolds } from './inventory-service';
import type { CheckoutServiceDeps, SnapshotItem } from './checkout-helpers';

/**
 * Cancels a buyer's active checkout hold and releases its inventory reservations so the buyer
 * can immediately change fulfillment method without hitting a 409 self-block.
 * Any converted inspection hold whose decision window is still open is restored to report_ready.
 */
export function cancelCheckoutSession(
  deps: CheckoutServiceDeps,
  buyerId: string,
  checkoutSessionId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const session = deps.db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .get();
    if (!session) {
      return { ok: false as const, status: 404 as const, error: 'جلسة إتمام الطلب غير موجودة.' };
    }
    if (session.buyerId !== buyerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية هذه الجلسة.' };
    }
    if (session.status !== 'active') {
      return { ok: true as const, status: session.status, restoredInspectionIds: [] as string[] };
    }

    deps.db
      .update(checkoutSessions)
      .set({ status: 'cancelled', updatedAt: nowIso })
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .run();

    deps.sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET status = 'released', updated_at = ?
         WHERE checkout_session_id = ? AND kind = 'checkout_hold' AND status = 'active'`,
      )
      .run(nowIso, checkoutSessionId);

    const snapshots = JSON.parse(session.itemsSnapshotJson) as SnapshotItem[];
    const restoredInspectionIds: string[] = [];
    for (const item of snapshots) {
      if (!item.inspectionId) continue;
      const insp = deps.db
        .select()
        .from(inspectionRequests)
        .where(eq(inspectionRequests.id, item.inspectionId))
        .get();
      if (
        !insp ||
        insp.status !== 'proceeded' ||
        !insp.decisionExpiresAt ||
        insp.decisionExpiresAt <= nowIso
      ) {
        continue;
      }
      deps.db
        .update(inspectionRequests)
        .set({ status: 'report_ready', decidedAt: null, updatedAt: nowIso })
        .where(eq(inspectionRequests.id, insp.id))
        .run();
      deps.db
        .insert(inventoryReservations)
        .values({
          id: `res_${crypto.randomUUID()}`,
          variantId: insp.variantId,
          listingId: insp.listingId,
          holderUserId: buyerId,
          kind: 'inspection_hold',
          qty: 1,
          status: 'active',
          inspectionId: insp.id,
          expiresAt: insp.decisionExpiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();
      restoredInspectionIds.push(insp.id);
    }

    return { ok: true as const, status: 'cancelled' as const, restoredInspectionIds };
  });

  return tx.immediate();
}
