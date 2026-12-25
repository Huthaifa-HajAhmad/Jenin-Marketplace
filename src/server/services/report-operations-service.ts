import type Database from 'better-sqlite3';
import {
  buildRatioMetric,
  type DeliverySlaRefusalsReport,
  type DisputesRefundsReport,
  type InspectionRatesReport,
  type ReportPeriod,
} from '../../domain/reports/types';
import { buildDateClause, COMPLETED_AT_EXPR } from './report-commercial-service';

export function buildDeliverySlaRefusalsReport(
  sqlite: Database.Database,
  period: ReportPeriod,
): DeliverySlaRefusalsReport {
  const params: unknown[] = [];
  const where = buildDateClause('created_at', period, params);

  const ordRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_orders,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_cnt,
        COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_cnt,
        COALESCE(SUM(CASE
          WHEN status = 'cancelled'
            AND COALESCE(cancellation_type, '') NOT IN ('pre_custody_cancel', 'buyer_delay_cancel', 'shop_cancel')
            AND (
              arrived_at_hub_at IS NOT NULL
              OR handed_over_at IS NOT NULL
              OR cancellation_type IS NOT NULL
              OR EXISTS (
                SELECT 1 FROM buyer_reliability_events bre
                WHERE bre.order_id = orders.id
              )
            )
          THEN 1 ELSE 0
        END), 0) AS failed_attempted_cnt,
        COALESCE(SUM(CASE WHEN status = 'completed' AND fulfillment_method = 'shop_pickup' THEN 1 ELSE 0 END), 0) AS shop_cnt,
        COALESCE(SUM(CASE WHEN status = 'completed' AND fulfillment_method = 'hub_delivery' THEN 1 ELSE 0 END), 0) AS hub_cnt,
        COALESCE(SUM(CASE WHEN status = 'completed' AND fulfillment_method = 'direct_courier' THEN 1 ELSE 0 END), 0) AS courier_cnt,
        COALESCE(SUM(CASE WHEN confirmed_late = 1 THEN 1 ELSE 0 END), 0) AS late_cnt
      FROM orders
      WHERE 1=1 ${where}`,
    )
    .get(...params) as {
    total_orders: number;
    completed_cnt: number;
    cancelled_cnt: number;
    failed_attempted_cnt: number;
    shop_cnt: number;
    hub_cnt: number;
    courier_cnt: number;
    late_cnt: number;
  };

  const prepParams: unknown[] = [];
  const prepWhere = buildDateClause('created_at', period, prepParams);
  const prepRows = sqlite
    .prepare(
      `SELECT created_at, COALESCE(arrived_at_hub_at, handed_over_at) AS ready_at
      FROM orders
      WHERE COALESCE(arrived_at_hub_at, handed_over_at) IS NOT NULL ${prepWhere}`,
    )
    .all(...prepParams) as Array<{ created_at: string; ready_at: string }>;

  let prepHours = 0;
  let prepCount = 0;
  for (const r of prepRows) {
    const a = new Date(r.created_at).getTime();
    const b = new Date(r.ready_at).getTime();
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      prepHours += (b - a) / (1000 * 60 * 60);
      prepCount += 1;
    }
  }

  const refParams: unknown[] = [];
  const refWhere = buildDateClause('created_at', period, refParams);
  const refRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_events,
        COALESCE(SUM(CASE WHEN event_type = 'justified_refusal' THEN 1 ELSE 0 END), 0) AS justified_cnt,
        COALESCE(SUM(CASE WHEN event_type = 'unjustified_refusal' THEN 1 ELSE 0 END), 0) AS unjustified_cnt,
        COALESCE(SUM(CASE WHEN event_type = 'no_show' THEN 1 ELSE 0 END), 0) AS noshow_cnt,
        COALESCE(SUM(CASE WHEN event_type = 'emergency_exception' THEN 1 ELSE 0 END), 0) AS emergency_cnt
      FROM buyer_reliability_events
      WHERE 1=1 ${refWhere}`,
    )
    .get(...refParams) as {
    total_events: number;
    justified_cnt: number;
    unjustified_cnt: number;
    noshow_cnt: number;
    emergency_cnt: number;
  };

  const attempted = ordRow.completed_cnt + ordRow.failed_attempted_cnt;

  return {
    attemptedDeliveriesCount: attempted,
    successfulDeliveriesCount: ordRow.completed_cnt,
    deliverySuccessRate: buildRatioMetric(ordRow.completed_cnt, attempted),
    shopPickupCompletedCount: ordRow.shop_cnt,
    hubDeliveryCompletedCount: ordRow.hub_cnt,
    directCourierCompletedCount: ordRow.courier_cnt,
    cancelledOrdersCount: ordRow.cancelled_cnt,
    cancellationRate: buildRatioMetric(ordRow.cancelled_cnt, ordRow.total_orders),
    lateSellerConfirmationsCount: ordRow.late_cnt,
    avgPreparationHours: prepCount > 0 ? Math.round((prepHours / prepCount) * 10) / 10 : null,
    refusals: {
      totalEvents: refRow.total_events,
      justifiedRefusals: refRow.justified_cnt,
      unjustifiedRefusals: refRow.unjustified_cnt,
      noShows: refRow.noshow_cnt,
      emergencyExceptions: refRow.emergency_cnt,
      unjustifiedRefusalRate: buildRatioMetric(refRow.unjustified_cnt, attempted),
    },
  };
}

export function buildInspectionRatesReport(
  sqlite: Database.Database,
  period: ReportPeriod,
): InspectionRatesReport {
  const params: unknown[] = [];
  const where = buildDateClause('created_at', period, params);

  const row = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_req,
        COALESCE(SUM(CASE WHEN finding IS NOT NULL THEN 1 ELSE 0 END), 0) AS completed_rep,
        COALESCE(SUM(CASE WHEN finding = 'match' THEN 1 ELSE 0 END), 0) AS match_cnt,
        COALESCE(SUM(CASE WHEN finding = 'disclosed_flaw' THEN 1 ELSE 0 END), 0) AS flaw_cnt,
        COALESCE(SUM(CASE WHEN finding = 'material_mismatch' THEN 1 ELSE 0 END), 0) AS mismatch_cnt,
        COALESCE(SUM(CASE WHEN status = 'proceeded' THEN 1 ELSE 0 END), 0) AS proceeded_cnt,
        COALESCE(SUM(CASE WHEN status = 'declined' THEN 1 ELSE 0 END), 0) AS declined_cnt,
        COALESCE(SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END), 0) AS expired_cnt,
        COALESCE(SUM(CASE WHEN fee_payer = 'requester' THEN 1 ELSE 0 END), 0) AS req_payer_cnt,
        COALESCE(SUM(CASE WHEN fee_payer = 'seller' THEN 1 ELSE 0 END), 0) AS sel_payer_cnt,
        COALESCE(SUM(CASE WHEN fee_collection_status IN ('collected_cash', 'deducted_seller_ledger') THEN fee_agorot ELSE 0 END), 0) AS collected_fees
      FROM inspection_requests
      WHERE 1=1 ${where}`,
    )
    .get(...params) as {
    total_req: number;
    completed_rep: number;
    match_cnt: number;
    flaw_cnt: number;
    mismatch_cnt: number;
    proceeded_cnt: number;
    declined_cnt: number;
    expired_cnt: number;
    req_payer_cnt: number;
    sel_payer_cnt: number;
    collected_fees: number;
  };

  const passCount = row.match_cnt + row.flaw_cnt;

  return {
    totalRequestsCount: row.total_req,
    completedReportsCount: row.completed_rep,
    matchCount: row.match_cnt,
    disclosedFlawCount: row.flaw_cnt,
    materialMismatchCount: row.mismatch_cnt,
    passRate: buildRatioMetric(passCount, row.completed_rep),
    mismatchRate: buildRatioMetric(row.mismatch_cnt, row.completed_rep),
    buyerProceededCount: row.proceeded_cnt,
    buyerDeclinedCount: row.declined_cnt,
    expiredCount: row.expired_cnt,
    feePayerBreakdown: {
      requesterPaidCount: row.req_payer_cnt,
      sellerPaidCount: row.sel_payer_cnt,
    },
    collectedInspectionFeesAgorot: row.collected_fees,
  };
}

export function buildDisputesRefundsReport(
  sqlite: Database.Database,
  period: ReportPeriod,
): DisputesRefundsReport {
  const dParams: unknown[] = [];
  const dWhere = buildDateClause('created_at', period, dParams);
  const dRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_cnt,
        COALESCE(SUM(CASE WHEN status IN ('open_awaiting_response', 'responded_under_review', 'appealed') THEN 1 ELSE 0 END), 0) AS open_cnt,
        COALESCE(SUM(CASE WHEN status IN ('mutual_agreement', 'decided', 'final_closed') THEN 1 ELSE 0 END), 0) AS resolved_cnt,
        COALESCE(SUM(CASE WHEN appeal_count > 0 THEN 1 ELSE 0 END), 0) AS appealed_cnt
      FROM dispute_cases
      WHERE 1=1 ${dWhere}`,
    )
    .get(...dParams) as {
    total_cnt: number;
    open_cnt: number;
    resolved_cnt: number;
    appealed_cnt: number;
  };

  const byReason = sqlite
    .prepare(
      `SELECT reason, COUNT(*) AS count
      FROM dispute_cases
      WHERE 1=1 ${dWhere}
      GROUP BY reason
      ORDER BY count DESC`,
    )
    .all(...dParams) as Array<{ reason: string; count: number }>;

  const byRemedy = sqlite
    .prepare(
      `SELECT decided_remedy AS remedy, COUNT(*) AS count
      FROM dispute_cases
      WHERE decided_remedy IS NOT NULL ${dWhere}
      GROUP BY decided_remedy
      ORDER BY count DESC`,
    )
    .all(...dParams) as Array<{ remedy: string; count: number }>;

  const oParams: unknown[] = [];
  const oWhere = buildDateClause(COMPLETED_AT_EXPR, period, oParams);
  const oRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS paid_orders
      FROM orders o
      WHERE o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded', 'refunded')
        ${oWhere}`,
    )
    .get(...oParams) as { paid_orders: number };

  const holdRow = sqlite
    .prepare(`SELECT COALESCE(SUM(amount_agorot), 0) AS held FROM dispute_holds WHERE status = 'active'`)
    .get() as { held: number };

  const rParams: unknown[] = [];
  const rWhere = buildDateClause(COMPLETED_AT_EXPR, period, rParams);
  const rRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS alloc_cnt,
        COALESCE(SUM(ra.principal_agorot), 0) AS principal,
        COALESCE(SUM(ra.delivery_refund_agorot), 0) AS delivery_ref,
        COALESCE(SUM(ra.commission_reversed_agorot), 0) AS comm_rev
      FROM refund_allocations ra
      INNER JOIN orders o ON o.id = ra.order_id
      WHERE o.status = 'completed'
        AND o.payment_status IN ('collected', 'partially_refunded', 'refunded')
        ${rWhere}`,
    )
    .get(...rParams) as {
    alloc_cnt: number;
    principal: number;
    delivery_ref: number;
    comm_rev: number;
  };

  return {
    totalDisputesCount: dRow.total_cnt,
    openDisputesCount: dRow.open_cnt,
    resolvedDisputesCount: dRow.resolved_cnt,
    appealedDisputesCount: dRow.appealed_cnt,
    disputeRate: buildRatioMetric(dRow.total_cnt, oRow.paid_orders),
    activeDisputedHeldAgorot: holdRow.held,
    refundAllocationsCount: rRow.alloc_cnt,
    totalRefundedPrincipalAgorot: rRow.principal,
    totalDeliveryRefundedAgorot: rRow.delivery_ref,
    totalCommissionReversedAgorot: rRow.comm_rev,
    byReason,
    byRemedy,
  };
}
