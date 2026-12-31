import type Database from 'better-sqlite3';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { AdminOrdersQuery } from '../../shared/contracts/api';
import type { AppDb } from '../db/connection';
import { consolidationGroups, orderItems, orders, users } from '../db/schema';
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
  const sellerIds = [...new Set(rows.map((order) => order.sellerId))];
  const sellers = sellerIds.length > 0
    ? new Map(
        deps.db
          .select({
            id: users.id,
            aliasName: users.aliasName,
            shopName: users.shopName,
            area: users.area,
            phone: users.phoneE164,
          })
          .from(users)
          .where(inArray(users.id, sellerIds))
          .all()
          .map((u) => [u.id, u]),
      )
    : new Map<string, { id: string; aliasName: string; shopName: string | null; area: string; phone: string }>();
  const buyerIds = [...new Set(rows.map((order) => order.buyerId))];
  const buyerPhones = buyerIds.length > 0
    ? new Map(deps.db.select({ id: users.id, phone: users.phoneE164 }).from(users)
        .where(inArray(users.id, buyerIds)).all().map((u) => [u.id, u.phone]))
    : new Map<string, string>();
  const groupIds = [...new Set(rows.map((order) => order.checkoutGroupId))];
  const incompleteGroups = new Set<string>();
  const groupOrderCounts = new Map<string, number>();
  if (groupIds.length > 0) {
    const siblings = deps.db.select({ groupId: orders.checkoutGroupId, status: orders.status, custodyStatus: orders.custodyStatus })
      .from(orders).where(inArray(orders.checkoutGroupId, groupIds)).all();
    for (const grp of groupIds) {
      const groupRows = siblings.filter((s) => s.groupId === grp);
      groupOrderCounts.set(grp, groupRows.filter((s) => s.status !== 'cancelled').length);
      const active = groupRows.filter((s) => s.status !== 'cancelled' && s.status !== 'completed');
      if (active.length > 1 && active.some((s) => s.custodyStatus === 'with_seller')) {
        incompleteGroups.add(grp);
      }
    }
  }
  return {
    total,
    rows: withBuyerContact(deps.db, rows).map((order) => {
      const rawPhone = buyerPhones.get(order.buyerId) ?? '';
      const validPhone = !rawPhone || rawPhone.startsWith('deleted-') || rawPhone.startsWith('unverified-') ? null : rawPhone;
      const seller = sellers.get(order.sellerId);
      const isOpenOrder = order.status !== 'completed' && order.status !== 'cancelled';
      const isOpenPickup = order.fulfillmentMethod === 'shop_pickup' && isOpenOrder;
      const needsSellerPickup =
        isOpenOrder && (order.custodyStatus === 'with_seller' || order.custodyStatus === 'dispatched_courier');
      const rawSellerPhone = seller?.phone ?? '';
      const validSellerAccountPhone =
        !rawSellerPhone || rawSellerPhone.startsWith('deleted-') || rawSellerPhone.startsWith('unverified-')
          ? null
          : rawSellerPhone;
      return {
        ...order,
        sellerDisplayName: seller ? (seller.shopName?.trim() || seller.aliasName) : '-',
        sellerArea: isOpenOrder ? (seller?.area ?? null) : null,
        sellerPhone: needsSellerPickup ? (order.sellerPickupPhone ?? validSellerAccountPhone) : null,
        buyerPhone: isOpenPickup ? validPhone : null,
        isParcelIncomplete: incompleteGroups.has(order.checkoutGroupId),
        groupOrderCount: groupOrderCounts.get(order.checkoutGroupId) ?? 1,
        items: items.filter((item) => item.orderId === order.id),
        hasBlockingDisputeCase: isRefundBlockedByDispute(deps, order),
      };
    }),
  };
}
