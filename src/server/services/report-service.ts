import type Database from 'better-sqlite3';
import {
  normalizeReportPeriod,
  REPORT_KEYS,
  type ReportKey,
  type StaffReportsBundle,
} from '../../domain/reports/types';
import {
  buildBuyerSellerRetentionReport,
  buildCommercialRevenueReport,
  buildMarketplaceInventoryReport,
} from './report-commercial-service';
import {
  buildAnonymousDonationsReport,
  buildOwnerTimeCapacityReport,
  createOwnerHourEntry,
  deleteOwnerHourEntry,
  listOwnerHours,
} from './report-hours-donations-service';
import { buildCashSettlementReport } from './report-cash-service';
import {
  buildDeliverySlaRefusalsReport,
  buildDisputesRefundsReport,
  buildInspectionRatesReport,
} from './report-operations-service';

export { createOwnerHourEntry, deleteOwnerHourEntry, listOwnerHours };

export interface ReportServiceContext {
  sqlite: Database.Database;
  now?: () => Date;
}

export function isReportKey(value: string): value is ReportKey {
  return (REPORT_KEYS as readonly string[]).includes(value);
}

export function getAllStaffReports(
  ctx: ReportServiceContext,
  from?: string | null,
  to?: string | null,
): StaffReportsBundle {
  const period = normalizeReportPeriod(from, to);
  const now = (ctx.now ?? (() => new Date()))();

  const commercial = buildCommercialRevenueReport(ctx.sqlite, period);
  const inventory = buildMarketplaceInventoryReport(ctx.sqlite, period, now);
  const retention = buildBuyerSellerRetentionReport(ctx.sqlite, period, now);
  const delivery = buildDeliverySlaRefusalsReport(ctx.sqlite, period);
  const inspections = buildInspectionRatesReport(ctx.sqlite, period);
  const disputes = buildDisputesRefundsReport(ctx.sqlite, period);
  const cashSettlement = buildCashSettlementReport(ctx.sqlite, period);
  const ownerTime = buildOwnerTimeCapacityReport(
    ctx.sqlite,
    period,
    commercial.netFeeRevenueAgorot,
    commercial.completedPaidOrdersCount,
  );
  const donations = buildAnonymousDonationsReport(ctx.sqlite, period, now);

  return {
    generatedAt: now.toISOString(),
    period,
    reports: {
      commercial_revenue: commercial,
      marketplace_inventory: inventory,
      buyer_seller_retention: retention,
      delivery_sla_refusals: delivery,
      inspection_rates: inspections,
      disputes_refunds: disputes,
      cash_settlement_reconciliation: cashSettlement,
      owner_time_capacity: ownerTime,
      anonymous_donations: donations,
    },
  };
}

export function getSingleStaffReport(
  ctx: ReportServiceContext,
  reportKey: ReportKey,
  from?: string | null,
  to?: string | null,
) {
  const period = normalizeReportPeriod(from, to);
  const now = (ctx.now ?? (() => new Date()))();

  const builders: Record<ReportKey, () => unknown> = {
    commercial_revenue: () => buildCommercialRevenueReport(ctx.sqlite, period),
    marketplace_inventory: () => buildMarketplaceInventoryReport(ctx.sqlite, period, now),
    buyer_seller_retention: () => buildBuyerSellerRetentionReport(ctx.sqlite, period, now),
    delivery_sla_refusals: () => buildDeliverySlaRefusalsReport(ctx.sqlite, period),
    inspection_rates: () => buildInspectionRatesReport(ctx.sqlite, period),
    disputes_refunds: () => buildDisputesRefundsReport(ctx.sqlite, period),
    cash_settlement_reconciliation: () => buildCashSettlementReport(ctx.sqlite, period),
    owner_time_capacity: () => {
      const commercial = buildCommercialRevenueReport(ctx.sqlite, period);
      return buildOwnerTimeCapacityReport(
        ctx.sqlite,
        period,
        commercial.netFeeRevenueAgorot,
        commercial.completedPaidOrdersCount,
      );
    },
    anonymous_donations: () => buildAnonymousDonationsReport(ctx.sqlite, period, now),
  };

  return {
    generatedAt: now.toISOString(),
    period,
    reportKey,
    report: builders[reportKey](),
  };
}
