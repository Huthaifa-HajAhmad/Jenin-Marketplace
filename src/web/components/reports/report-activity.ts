import type { ReportKey, StaffReportsBundle } from '@domain/reports/types';

type Reports = StaffReportsBundle['reports'];

function hasRevenueActivity(r: Reports['commercial_revenue']): boolean {
  return (
    r.completedPaidOrdersCount > 0 ||
    r.grossMerchandiseAgorot > 0 ||
    r.refundedPrincipalAgorot > 0 ||
    r.inspectionFeeRevenueAgorot > 0 ||
    r.netFeeRevenueAgorot !== 0 ||
    r.passedThroughDeliveryAgorot > 0
  );
}

function hasInventoryActivity(r: Reports['marketplace_inventory']): boolean {
  return (
    r.availableListingsCount > 0 ||
    r.totalSaleListingsCreatedCount > 0 ||
    r.totalPhysicalUnits > 0 ||
    r.soldListingsCount > 0
  );
}

function hasRetentionActivity(r: Reports['buyer_seller_retention']): boolean {
  return (
    r.registeredAccountsCount > 0 ||
    r.activeSellersCount > 0 ||
    r.participatingMerchantsCount > 0 ||
    r.uniqueCompletedBuyersCount > 0 ||
    r.revealedPublicReviewsCount > 0
  );
}

function hasDeliveryActivity(r: Reports['delivery_sla_refusals']): boolean {
  return (
    r.attemptedDeliveriesCount > 0 ||
    r.cancelledOrdersCount > 0 ||
    r.lateSellerConfirmationsCount > 0 ||
    r.refusals.totalEvents > 0
  );
}

function hasDisputeActivity(r: Reports['disputes_refunds']): boolean {
  return r.totalDisputesCount > 0 || r.refundAllocationsCount > 0 || r.activeDisputedHeldAgorot > 0;
}

function hasCashActivity(r: Reports['cash_settlement_reconciliation']): boolean {
  return (
    r.cashEventsCount > 0 ||
    r.expectedCashAgorot > 0 ||
    r.actualCashAgorot > 0 ||
    r.cashVarianceAgorot !== 0 ||
    r.settlements.totalCount > 0
  );
}

function hasDonationActivity(r: Reports['anonymous_donations']): boolean {
  return (
    r.totalDonationListingsCount > 0 ||
    r.activeDonationListingsCount > 0 ||
    r.participatingDonorsCount > 0 ||
    r.pendingRequestsCount > 0 ||
    r.selectedRequestsCount > 0 ||
    r.completedDonationsCount > 0 ||
    r.uniqueRequestersCount > 0
  );
}

/** True when a report has data to show; owner hours stays reachable so staff can enter time. */
export function hasReportActivity(key: ReportKey, reports: Reports): boolean {
  switch (key) {
    case 'commercial_revenue':
      return hasRevenueActivity(reports.commercial_revenue);
    case 'marketplace_inventory':
      return hasInventoryActivity(reports.marketplace_inventory);
    case 'buyer_seller_retention':
      return hasRetentionActivity(reports.buyer_seller_retention);
    case 'delivery_sla_refusals':
      return hasDeliveryActivity(reports.delivery_sla_refusals);
    case 'inspection_rates':
      return reports.inspection_rates.totalRequestsCount > 0 || reports.inspection_rates.completedReportsCount > 0 || reports.inspection_rates.collectedInspectionFeesAgorot > 0;
    case 'disputes_refunds':
      return hasDisputeActivity(reports.disputes_refunds);
    case 'cash_settlement_reconciliation':
      return hasCashActivity(reports.cash_settlement_reconciliation);
    case 'owner_time_capacity':
      return true;
    case 'anonymous_donations':
      return hasDonationActivity(reports.anonymous_donations);
  }
}

export function emptyReportsLabel(count: number): string {
  if (count === 1) return 'تقرير واحد بدون نشاط في هذه الفترة';
  if (count === 2) return 'تقريران بدون نشاط في هذه الفترة';
  if (count <= 10) return `${count} تقارير بدون نشاط في هذه الفترة`;
  return `${count} تقريراً بدون نشاط في هذه الفترة`;
}
