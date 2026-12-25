import type Database from 'better-sqlite3';
import type {
  CashSettlementReconciliationReport,
  ReportPeriod,
} from '../../domain/reports/types';
import { buildDateClause } from './report-commercial-service';

export function buildCashSettlementReport(
  sqlite: Database.Database,
  period: ReportPeriod,
): CashSettlementReconciliationReport {
  const cParams: unknown[] = [];
  const cWhere = buildDateClause('created_at', period, cParams);

  const byCustodian = sqlite
    .prepare(
      // Money that goes out counts as negative. Money a courier hands over moves from the courier to the shop.
      `WITH moves AS (
        SELECT custodian, 1 AS events,
          CASE WHEN event_type IN ('buyer_refund', 'seller_payout') THEN -ABS(expected_agorot) ELSE expected_agorot END AS expected,
          CASE WHEN event_type IN ('buyer_refund', 'seller_payout') THEN -ABS(actual_agorot) ELSE actual_agorot END AS actual
        FROM cash_collection_events WHERE 1=1 ${cWhere}
        UNION ALL
        SELECT 'courier', 0, -expected_agorot, -actual_agorot
        FROM cash_collection_events WHERE event_type = 'courier_remittance' ${cWhere}
      )
      SELECT custodian, SUM(events) AS eventsCount, SUM(expected) AS expectedAgorot, SUM(actual) AS actualAgorot,
        SUM(actual - expected) AS varianceAgorot
      FROM moves
      GROUP BY custodian
      ORDER BY custodian ASC`,
    )
    .all(...cParams, ...cParams) as CashSettlementReconciliationReport['byCustodian'];

  let cashEventsCount = 0;
  let expectedCashAgorot = 0;
  let actualCashAgorot = 0;
  let cashVarianceAgorot = 0;
  for (const c of byCustodian) {
    cashEventsCount += c.eventsCount;
    expectedCashAgorot += c.expectedAgorot;
    actualCashAgorot += c.actualAgorot;
    cashVarianceAgorot += c.varianceAgorot;
  }

  const sParams: unknown[] = [];
  const sWhere = buildDateClause('created_at', period, sParams);
  const sRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_cnt,
        COALESCE(SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END), 0) AS ready_cnt,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_cnt,
        COALESCE(SUM(CASE WHEN status = 'invalidated' THEN 1 ELSE 0 END), 0) AS inv_cnt,
        COALESCE(SUM(CASE WHEN status != 'invalidated' THEN payable_agorot ELSE 0 END), 0) AS payable,
        COALESCE(SUM(CASE WHEN status != 'invalidated' THEN transfer_fee_agorot ELSE 0 END), 0) AS xfer_fees,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN net_disbursed_agorot ELSE 0 END), 0) AS disbursed,
        COALESCE(SUM(CASE WHEN status != 'invalidated' THEN disputed_held_agorot ELSE 0 END), 0) AS held,
        COALESCE(SUM(CASE WHEN status != 'invalidated' THEN pending_eligibility_agorot ELSE 0 END), 0) AS pending_elig,
        COALESCE(SUM(CASE WHEN status != 'invalidated' THEN reconciliation_diff_agorot ELSE 0 END), 0) AS rec_diff,
        COALESCE(SUM(CASE WHEN status != 'invalidated' AND reconciliation_diff_agorot != 0 THEN 1 ELSE 0 END), 0) AS unrec_cnt
      FROM weekly_settlements
      WHERE 1=1 ${sWhere}`,
    )
    .get(...sParams) as {
    total_cnt: number;
    ready_cnt: number;
    paid_cnt: number;
    inv_cnt: number;
    payable: number;
    xfer_fees: number;
    disbursed: number;
    held: number;
    pending_elig: number;
    rec_diff: number;
    unrec_cnt: number;
  };

  return {
    cashEventsCount,
    expectedCashAgorot,
    actualCashAgorot,
    cashVarianceAgorot,
    byCustodian,
    settlements: {
      totalCount: sRow.total_cnt,
      readyCount: sRow.ready_cnt,
      paidCount: sRow.paid_cnt,
      invalidatedCount: sRow.inv_cnt,
      totalPayableAgorot: sRow.payable,
      totalTransferFeesAgorot: sRow.xfer_fees,
      totalNetDisbursedAgorot: sRow.disbursed,
      totalDisputedHeldAgorot: sRow.held,
      totalPendingEligibilityAgorot: sRow.pending_elig,
      totalReconciliationDiffAgorot: sRow.rec_diff,
      unreconciledCount: sRow.unrec_cnt,
    },
  };
}
