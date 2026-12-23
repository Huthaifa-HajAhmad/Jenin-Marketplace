import type Database from 'better-sqlite3';
import {
  buildRatioMetric,
  computeRatePct,
  type BuyerSellerRetentionReport,
  type CommercialRevenueReport,
  type MarketplaceInventoryReport,
  type ReportPeriod,
} from '../../domain/reports/types';

export function buildDateClause(
  column: string,
  period: ReportPeriod,
  params: unknown[],
): string {
  const parts: string[] = [];
  if (period.fromIso) {
    parts.push(`${column} >= ?`);
    params.push(period.fromIso);
  }
  if (period.toIso) {
    parts.push(`${column} <= ?`);
    params.push(period.toIso);
  }
  return parts.length > 0 ? ` AND ${parts.join(' AND ')}` : '';
}

export const COMPLETED_AT_EXPR = 'COALESCE(o.handed_over_at, o.updated_at)';

export function buildCommercialRevenueReport(
  sqlite: Database.Database,
  period: ReportPeriod,
): CommercialRevenueReport {
  const orderParams: unknown[] = [];
  const orderWhere = buildDateClause(COMPLETED_AT_EXPR, period, orderParams);

  const ordRow = sqlite
    .prepare(
      `SELECT
        COALESCE(SUM(CASE
          WHEN o.payment_status IN ('collected', 'partially_refunded') AND o.custody_status != 'refunded'
          THEN 1 ELSE 0
        END), 0) AS paid_orders,
        COALESCE(SUM(CASE
          WHEN o.payment_status IN ('collected', 'partially_refunded') AND o.custody_status != 'refunded'
          THEN o.subtotal_agorot ELSE 0
        END), 0) AS paid_gmv,
        COALESCE(SUM(o.subtotal_agorot), 0) AS gmv,
        COALESCE(SUM(CASE WHEN o.service_mode = 'self' THEN o.commission_agorot ELSE 0 END), 0) AS std_fee,
        COALESCE(SUM(CASE WHEN o.service_mode = 'managed' THEN o.commission_agorot ELSE 0 END), 0) AS mng_fee,
        COALESCE(SUM(o.delivery_fee_agorot), 0) AS delivery_total
      FROM orders o
      WHERE o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded', 'refunded')
        ${orderWhere}`,
    )
    .get(...orderParams) as {
    paid_orders: number;
    paid_gmv: number;
    gmv: number;
    std_fee: number;
    mng_fee: number;
    delivery_total: number;
  };

  const itemsParams: unknown[] = [];
  const itemsWhere = buildDateClause(COMPLETED_AT_EXPR, period, itemsParams);
  const itemsRow = sqlite
    .prepare(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS items_count
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded')
        AND o.custody_status != 'refunded'
        ${itemsWhere}`,
    )
    .get(...itemsParams) as { items_count: number };

  const refundParams: unknown[] = [];
  const refundWhere = buildDateClause(COMPLETED_AT_EXPR, period, refundParams);
  const refundRow = sqlite
    .prepare(
      `SELECT
        COALESCE(SUM(ra.principal_agorot), 0) AS principal,
        COALESCE(SUM(ra.delivery_refund_agorot), 0) AS delivery_refund,
        COALESCE(SUM(ra.commission_reversed_agorot), 0) AS comm_rev
      FROM refund_allocations ra
      INNER JOIN orders o ON o.id = ra.order_id
      WHERE o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded', 'refunded')
        ${refundWhere}`,
    )
    .get(...refundParams) as { principal: number; delivery_refund: number; comm_rev: number };

  const inspParams: unknown[] = [];
  const inspWhere = buildDateClause('created_at', period, inspParams);
  const inspRow = sqlite
    .prepare(
      `SELECT COALESCE(SUM(fee_agorot), 0) AS insp_rev
      FROM inspection_requests
      WHERE fee_collection_status IN ('collected_cash', 'deducted_seller_ledger')
        ${inspWhere}`,
    )
    .get(...inspParams) as { insp_rev: number };

  const completedPaidOrdersCount = ordRow.paid_orders;
  const completedItemsCount = itemsRow.items_count;
  const grossMerchandiseAgorot = ordRow.gmv;
  const refundedPrincipalAgorot = refundRow.principal;
  const netMerchandiseAgorot = Math.max(0, grossMerchandiseAgorot - refundedPrincipalAgorot);
  const standardFeeAgorot = ordRow.std_fee;
  const managedFeeAgorot = ordRow.mng_fee;
  const inspectionFeeRevenueAgorot = inspRow.insp_rev;
  const reversedCommissionAgorot = refundRow.comm_rev;
  const netFeeRevenueAgorot =
    standardFeeAgorot + managedFeeAgorot + inspectionFeeRevenueAgorot - reversedCommissionAgorot;

  return {
    completedPaidOrdersCount,
    completedItemsCount,
    grossMerchandiseAgorot,
    refundedPrincipalAgorot,
    netMerchandiseAgorot,
    averageOrderValueAgorot:
      completedPaidOrdersCount > 0 ? Math.round(ordRow.paid_gmv / completedPaidOrdersCount) : 0,
    averageItemValueAgorot:
      completedItemsCount > 0 ? Math.round(ordRow.paid_gmv / completedItemsCount) : 0,
    standardFeeAgorot,
    managedFeeAgorot,
    inspectionFeeRevenueAgorot,
    reversedCommissionAgorot,
    netFeeRevenueAgorot,
    effectiveTakeRatePct: computeRatePct(netFeeRevenueAgorot, netMerchandiseAgorot),
    passedThroughDeliveryAgorot: Math.max(0, ordRow.delivery_total - refundRow.delivery_refund),
  };
}

export function buildMarketplaceInventoryReport(
  sqlite: Database.Database,
  period: ReportPeriod,
  now: Date = new Date(),
): MarketplaceInventoryReport {
  const nowIso = now.toISOString();

  const activeListings = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS active_count,
        COALESCE(SUM(CASE WHEN seller_channel = 'personal' THEN 1 ELSE 0 END), 0) AS personal_cnt,
        COALESCE(SUM(CASE WHEN seller_channel = 'merchant' THEN 1 ELSE 0 END), 0) AS merchant_cnt,
        COALESCE(SUM(CASE WHEN service_mode = 'self' THEN 1 ELSE 0 END), 0) AS self_cnt,
        COALESCE(SUM(CASE WHEN service_mode = 'managed' THEN 1 ELSE 0 END), 0) AS managed_cnt
      FROM listings
      WHERE listing_type = 'sale' AND moderation_status = 'active' AND expires_at > ?`,
    )
    .get(nowIso) as {
    active_count: number;
    personal_cnt: number;
    merchant_cnt: number;
    self_cnt: number;
    managed_cnt: number;
  };

  const unitsRow = sqlite
    .prepare(
      `SELECT
        COALESCE(SUM(v.physical_stock), 0) AS physical_units,
        COALESCE(SUM(MAX(0, v.physical_stock - COALESCE(r.reserved_qty, 0))), 0) AS available_units
      FROM listing_variants v
      INNER JOIN listings l ON l.id = v.listing_id
      LEFT JOIN (
        SELECT variant_id, SUM(qty) AS reserved_qty
        FROM inventory_reservations
        WHERE status = 'active' AND (expires_at IS NULL OR expires_at > ?)
        GROUP BY variant_id
      ) r ON r.variant_id = v.id
      WHERE l.listing_type = 'sale' AND l.moderation_status = 'active' AND l.expires_at > ?`,
    )
    .get(nowIso, nowIso) as { physical_units: number; available_units: number };

  const createdParams: unknown[] = [];
  const createdWhere = buildDateClause('created_at', period, createdParams);
  const createdRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS total_created
      FROM listings
      WHERE listing_type = 'sale' ${createdWhere}`,
    )
    .get(...createdParams) as { total_created: number };

  const soldParams: unknown[] = [];
  const soldWhere = buildDateClause(COMPLETED_AT_EXPR, period, soldParams);
  const soldRows = sqlite
    .prepare(
      `SELECT
        l.id AS listing_id,
        l.created_at AS listing_created_at,
        MIN(COALESCE(o.handed_over_at, o.updated_at)) AS sold_at
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      INNER JOIN listings l ON l.id = oi.listing_id
      WHERE l.listing_type = 'sale'
        AND o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded')
        AND o.custody_status != 'refunded'
        ${soldWhere}
      GROUP BY l.id`,
    )
    .all(...soldParams) as Array<{ listing_id: string; listing_created_at: string; sold_at: string }>;

  let totalHours = 0;
  let validDurations = 0;
  for (const row of soldRows) {
    const startMs = new Date(row.listing_created_at).getTime();
    const endMs = new Date(row.sold_at).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      totalHours += (endMs - startMs) / (1000 * 60 * 60);
      validDurations += 1;
    }
  }

  return {
    availableListingsCount: activeListings.active_count,
    totalSaleListingsCreatedCount: createdRow.total_created,
    totalPhysicalUnits: unitsRow.physical_units,
    availableUnits: unitsRow.available_units,
    soldListingsCount: soldRows.length,
    sellThrough: buildRatioMetric(soldRows.length, createdRow.total_created),
    avgTimeToSaleHours:
      validDurations > 0 ? Math.round((totalHours / validDurations) * 10) / 10 : null,
    byChannel: {
      personalListings: activeListings.personal_cnt,
      merchantListings: activeListings.merchant_cnt,
    },
    byServiceMode: {
      selfListings: activeListings.self_cnt,
      managedListings: activeListings.managed_cnt,
    },
  };
}

export function buildBuyerSellerRetentionReport(
  sqlite: Database.Database,
  period: ReportPeriod,
  now: Date = new Date(),
): BuyerSellerRetentionReport {
  const nowIso = now.toISOString();
  const userRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS registered_count,
        COALESCE(SUM(CASE WHEN is_approved_merchant = 1 THEN 1 ELSE 0 END), 0) AS merchants_count
      FROM users`,
    )
    .get() as { registered_count: number; merchants_count: number };

  const activeSellersRow = sqlite
    .prepare(
      `SELECT COUNT(DISTINCT seller_id) AS active_sellers
      FROM listings
      WHERE listing_type = 'sale' AND moderation_status = 'active' AND expires_at > ?`,
    )
    .get(nowIso) as { active_sellers: number };

  const buyerParams: unknown[] = [];
  const buyerWhere = buildDateClause('COALESCE(handed_over_at, updated_at)', period, buyerParams);
  const buyerRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS unique_buyers,
        COALESCE(SUM(CASE WHEN ord_cnt >= 2 THEN 1 ELSE 0 END), 0) AS repeat_buyers
      FROM (
        SELECT buyer_id, COUNT(*) AS ord_cnt
        FROM orders
        WHERE status = 'completed'
          AND payment_status IN ('collected', 'partially_refunded')
          AND custody_status != 'refunded'
          ${buyerWhere}
        GROUP BY buyer_id
      )`,
    )
    .get(...buyerParams) as { unique_buyers: number; repeat_buyers: number };

  const revParams: unknown[] = [];
  const revWhere = buildDateClause('created_at', period, revParams);
  const revRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS rev_cnt,
        AVG(overall_rating) AS avg_rating
      FROM order_reviews
      WHERE visibility = 'public_seller'
        AND moderation_status != 'removed'
        AND revealed_at IS NOT NULL
        ${revWhere}`,
    )
    .get(...revParams) as { rev_cnt: number; avg_rating: number | null };

  return {
    registeredAccountsCount: userRow.registered_count,
    activeSellersCount: activeSellersRow.active_sellers,
    participatingMerchantsCount: userRow.merchants_count,
    uniqueCompletedBuyersCount: buyerRow.unique_buyers,
    repeatBuyersCount: buyerRow.repeat_buyers,
    repeatBuyerRate: buildRatioMetric(buyerRow.repeat_buyers, buyerRow.unique_buyers),
    revealedPublicReviewsCount: revRow.rev_cnt,
    averageSellerRating:
      revRow.avg_rating !== null ? Math.round(revRow.avg_rating * 100) / 100 : null,
  };
}
