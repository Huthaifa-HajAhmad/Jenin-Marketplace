import type Database from 'better-sqlite3';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { AdminOrdersQuery } from '../../shared/contracts/api';
import type { AppDb } from '../db/connection';
import { consolidationGroups, orderItems, orders } from '../db/schema';
import { getHeldCase } from './held-case';
import { withBuyerContact } from './order-delivery';
import { getOrderRefundSummary } from './refund-service';

interface AdminOrdersDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

/** Nothing is left to do for a finished order. An open dispute keeps the order in the open list. */
const IS_FINISHED = sql`${orders.status} IN ('completed', 'cancelled') AND ${orders.isDisputed} = 0`;
const STATE_FILTER = { open: sql`NOT (${IS_FINISHED})`, finished: IS_FINISHED };

/** True when the money of this order can only be returned from its dispute page. */
function isRefundBlockedByDispute(deps: AdminOrdersDeps, order: typeof orders.$inferSelect) {
  const held = getHeldCase(deps.db, order.id);
  if (!held) return order.serviceMode === 'managed';
  if (held.status === 'appealed' || held.refundProcessingStatus !== 'pending_cash_refund') return true;
  const refund = getOrderRefundSummary(deps, order.id);
  const refundable = refund.ok ? refund.remainingRefundableCashAgorot : order.subtotalAgorot + (order.deliveryFeeAgorot ?? 0);
  return held.decidedRefundAgorot !== refundable;
}

/** One page of orders for staff, the newest first, and how many orders there are in total. */
export function listAdminOrders(deps: AdminOrdersDeps, { state, offset, limit }: AdminOrdersQuery) {
  const filter = state && STATE_FILTER[state];
  const total = deps.db.select({ count: sql<number>`count(*)` }).from(orders).where(filter).get()!.count;
  const rows = deps.db
    .select({ ...getTableColumns(orders), collectionExpiresAt: consolidationGroups.collectionExpiresAt })
    .from(orders)
    .leftJoin(consolidationGroups, eq(consolidationGroups.checkoutGroupId, orders.checkoutGroupId))
    .where(and(filter))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(limit)
    .offset(offset)
    .all();
  const items = deps.db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((order) => order.id))).all();
  return {
    total,
    rows: withBuyerContact(deps.db, rows).map((order) => ({
      ...order,
      items: items.filter((item) => item.orderId === order.id),
      hasBlockingDisputeCase: isRefundBlockedByDispute(deps, order),
    })),
  };
}
