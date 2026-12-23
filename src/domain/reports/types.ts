export const REPORT_KEYS = [
  'commercial_revenue',
  'marketplace_inventory',
  'buyer_seller_retention',
  'delivery_sla_refusals',
  'inspection_rates',
  'disputes_refunds',
  'cash_settlement_reconciliation',
  'owner_time_capacity',
  'anonymous_donations',
] as const;

export type ReportKey = (typeof REPORT_KEYS)[number];

export const REPORT_TITLES_AR: Record<ReportKey, string> = {
  commercial_revenue: 'الإيرادات التجارية ومعدل العمولة',
  marketplace_inventory: 'المخزون ومعدل التصريف',
  buyer_seller_retention: 'البائعون والمشترون المتكررون ورضا العملاء',
  delivery_sla_refusals: 'التوصيل والالتزام بالمهل وحالات الرفض',
  inspection_rates: 'نتائج الفحص ومعدل عدم المطابقة',
  disputes_refunds: 'النزاعات والاستردادات',
  cash_settlement_reconciliation: 'مطابقة النقد والتسويات الأسبوعية',
  owner_time_capacity: 'وقت المالك والطاقة التشغيلية والعائد بالساعة',
  anonymous_donations: 'ملخص التبرعات (إحصاءات مجمّعة)',
};

export const OWNER_HOUR_CATEGORIES = [
  'intake_inspection',
  'managed_listing',
  'order_fulfillment',
  'delivery_coordination',
  'disputes_support',
  'settlement_admin',
  'volunteer_dev',
  'other',
] as const;

export type OwnerHourCategory = (typeof OWNER_HOUR_CATEGORIES)[number];

export const OWNER_HOUR_CATEGORY_LABELS_AR: Record<OwnerHourCategory, string> = {
  intake_inspection: 'استلام وفحص القطع',
  managed_listing: 'تصوير وإدارة «خلّيها علينا»',
  order_fulfillment: 'تجهيز وتجميع الطلبات بالمركز',
  delivery_coordination: 'تنسيق التوصيل والاستلام',
  disputes_support: 'معالجة النزاعات ودعم العملاء',
  settlement_admin: 'التسويات والمطابقة المالية',
  volunteer_dev: 'تطوير وصيانة تقنية (تطوعي)',
  other: 'أعمال تشغيلية أخرى',
};

export interface ReportPeriod {
  fromDate: string | null;
  toDate: string | null;
  fromIso: string | null;
  toIso: string | null;
}

export interface RatioMetric {
  numerator: number;
  denominator: number;
  ratePct: number;
}

export interface CommercialRevenueReport {
  completedPaidOrdersCount: number;
  completedItemsCount: number;
  grossMerchandiseAgorot: number;
  refundedPrincipalAgorot: number;
  netMerchandiseAgorot: number;
  averageOrderValueAgorot: number;
  averageItemValueAgorot: number;
  standardFeeAgorot: number;
  managedFeeAgorot: number;
  inspectionFeeRevenueAgorot: number;
  reversedCommissionAgorot: number;
  netFeeRevenueAgorot: number;
  effectiveTakeRatePct: number;
  passedThroughDeliveryAgorot: number;
}

export interface MarketplaceInventoryReport {
  availableListingsCount: number;
  totalSaleListingsCreatedCount: number;
  totalPhysicalUnits: number;
  availableUnits: number;
  soldListingsCount: number;
  sellThrough: RatioMetric;
  avgTimeToSaleHours: number | null;
  byChannel: {
    personalListings: number;
    merchantListings: number;
  };
  byServiceMode: {
    selfListings: number;
    managedListings: number;
  };
}

export interface BuyerSellerRetentionReport {
  registeredAccountsCount: number;
  activeSellersCount: number;
  participatingMerchantsCount: number;
  uniqueCompletedBuyersCount: number;
  repeatBuyersCount: number;
  repeatBuyerRate: RatioMetric;
  revealedPublicReviewsCount: number;
  averageSellerRating: number | null;
}

export interface DeliverySlaRefusalsReport {
  attemptedDeliveriesCount: number;
  successfulDeliveriesCount: number;
  deliverySuccessRate: RatioMetric;
  shopPickupCompletedCount: number;
  hubDeliveryCompletedCount: number;
  directCourierCompletedCount: number;
  cancelledOrdersCount: number;
  cancellationRate: RatioMetric;
  lateSellerConfirmationsCount: number;
  avgPreparationHours: number | null;
  refusals: {
    totalEvents: number;
    justifiedRefusals: number;
    unjustifiedRefusals: number;
    noShows: number;
    emergencyExceptions: number;
    unjustifiedRefusalRate: RatioMetric;
  };
}

export interface InspectionRatesReport {
  totalRequestsCount: number;
  completedReportsCount: number;
  matchCount: number;
  disclosedFlawCount: number;
  materialMismatchCount: number;
  passRate: RatioMetric;
  mismatchRate: RatioMetric;
  buyerProceededCount: number;
  buyerDeclinedCount: number;
  expiredCount: number;
  feePayerBreakdown: {
    requesterPaidCount: number;
    sellerPaidCount: number;
  };
  collectedInspectionFeesAgorot: number;
}

export interface DisputesRefundsReport {
  totalDisputesCount: number;
  openDisputesCount: number;
  resolvedDisputesCount: number;
  appealedDisputesCount: number;
  disputeRate: RatioMetric;
  activeDisputedHeldAgorot: number;
  refundAllocationsCount: number;
  totalRefundedPrincipalAgorot: number;
  totalDeliveryRefundedAgorot: number;
  totalCommissionReversedAgorot: number;
  byReason: Array<{ reason: string; count: number }>;
  byRemedy: Array<{ remedy: string; count: number }>;
}

export interface CashSettlementReconciliationReport {
  cashEventsCount: number;
  expectedCashAgorot: number;
  actualCashAgorot: number;
  cashVarianceAgorot: number;
  byCustodian: Array<{
    custodian: string;
    eventsCount: number;
    expectedAgorot: number;
    actualAgorot: number;
    varianceAgorot: number;
  }>;
  settlements: {
    totalCount: number;
    readyCount: number;
    paidCount: number;
    invalidatedCount: number;
    totalPayableAgorot: number;
    totalTransferFeesAgorot: number;
    totalNetDisbursedAgorot: number;
    totalDisputedHeldAgorot: number;
    totalPendingEligibilityAgorot: number;
    totalReconciliationDiffAgorot: number;
    unreconciledCount: number;
  };
}

export interface OwnerHourEntryDto {
  id: string;
  workDate: string;
  category: OwnerHourCategory;
  durationMinutes: number;
  isVolunteerDev: boolean;
  expenseAgorot: number;
  notesAr: string | null;
  recordedById: string;
  createdAt: string;
}

export interface OwnerTimeCapacityReport {
  entriesCount: number;
  ownerMinutes: number;
  ownerHours: number;
  volunteerDevMinutes: number;
  volunteerDevHours: number;
  totalExpensesAgorot: number;
  netFeeRevenueAgorot: number;
  operatingIncomeAgorot: number;
  earningsPerOwnerHourAgorot: number | null;
  minutesPerCompletedOrder: number | null;
  byCategory: Array<{
    category: OwnerHourCategory;
    minutes: number;
    hours: number;
    expenseAgorot: number;
    entriesCount: number;
  }>;
}

export interface AnonymousDonationsReport {
  requestsTableAvailable: boolean;
  activeDonationListingsCount: number;
  totalDonationListingsCount: number;
  participatingDonorsCount: number;
  pendingRequestsCount: number;
  selectedRequestsCount: number;
  completedDonationsCount: number;
  uniqueRequestersCount: number;
  completionRate: RatioMetric;
  byCategory: Array<{
    category: string;
    listingsCount: number;
    completedCount: number;
  }>;
}

export interface StaffReportsBundle {
  generatedAt: string;
  period: ReportPeriod;
  reports: {
    commercial_revenue: CommercialRevenueReport;
    marketplace_inventory: MarketplaceInventoryReport;
    buyer_seller_retention: BuyerSellerRetentionReport;
    delivery_sla_refusals: DeliverySlaRefusalsReport;
    inspection_rates: InspectionRatesReport;
    disputes_refunds: DisputesRefundsReport;
    cash_settlement_reconciliation: CashSettlementReconciliationReport;
    owner_time_capacity: OwnerTimeCapacityReport;
    anonymous_donations: AnonymousDonationsReport;
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEBRON_TIMEZONE = 'Asia/Hebron';

const hebronPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: HEBRON_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getHebronParts(date: Date) {
  const parts = hebronPartsFormatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: String(Number(get('hour')) % 24).padStart(2, '0'),
    minute: get('minute'),
    second: get('second'),
  };
}

function getHebronOffsetMs(utcMs: number): number {
  const p = getHebronParts(new Date(utcMs));
  const ms = ((utcMs % 1000) + 1000) % 1000;
  const asUtcMs = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
    ms,
  );
  return asUtcMs - utcMs;
}

function hebronMidnightUtcMs(year: number, month: number, day: number): number {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const firstPass = guess - getHebronOffsetMs(guess);
  return guess - getHebronOffsetMs(firstPass);
}

/**
 * Formats a Date as YYYY-MM-DD in Asia/Hebron local time.
 */
export function formatHebronDateYmd(date: Date): string {
  const p = getHebronParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Converts a YYYY-MM-DD calendar date in Asia/Hebron into DST-safe UTC ISO start/end bounds.
 */
export function hebronDayRangeToUtcIso(dateYmd: string): { startIso: string; endIso: string } {
  const clean = dateYmd.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date: ${dateYmd}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() + 1 !== month ||
    utcCheck.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${dateYmd}`);
  }
  const startMs = hebronMidnightUtcMs(year, month, day);
  const nextMidnightMs = hebronMidnightUtcMs(year, month, day + 1);
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(nextMidnightMs - 1).toISOString(),
  };
}

export function computeRatePct(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function buildRatioMetric(numerator: number, denominator: number): RatioMetric {
  return {
    numerator,
    denominator,
    ratePct: computeRatePct(numerator, denominator),
  };
}

export function computeHourlyEarningsAgorot(
  operatingIncomeAgorot: number,
  ownerMinutes: number,
): number | null {
  if (ownerMinutes <= 0) return null;
  return Math.round((operatingIncomeAgorot * 60) / ownerMinutes);
}

export function normalizeReportPeriod(from?: string | null, to?: string | null): ReportPeriod {
  const fromClean = from?.trim() || null;
  const toClean = to?.trim() || null;

  const fromDate = fromClean && DATE_RE.test(fromClean) ? fromClean : null;
  const toDate = toClean && DATE_RE.test(toClean) ? toClean : null;

  const fromIso = fromDate ? hebronDayRangeToUtcIso(fromDate).startIso : fromClean;
  const toIso = toDate ? hebronDayRangeToUtcIso(toDate).endIso : toClean;

  return { fromDate, toDate, fromIso, toIso };
}
