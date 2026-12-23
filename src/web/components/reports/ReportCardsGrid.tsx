import { Fragment, useState, type ReactNode } from 'react';
import { REPORT_KEYS, type ReportKey, type StaffReportsBundle } from '@domain/reports/types';
import { CashReconciliationCard, DonationsCard } from '@web/components/reports/MoneyAndDonationReportCards';
import { DeliveryCard, DisputesCard, InspectionCard } from '@web/components/reports/OperationsReportCards';
import { emptyReportsLabel, hasReportActivity } from '@web/components/reports/report-activity';
import { CommercialRevenueCard, InventoryCard, RetentionCard } from '@web/components/reports/SalesReportCards';
import { Button } from '@web/components/ui';

type Reports = StaffReportsBundle['reports'];

interface ReportCardsGridProps {
  reports: Reports;
  selectedReport: ReportKey | 'all';
  ownerHoursSlot?: ReactNode;
}

/** How each report is drawn. Report 8 (owner time) is supplied by the page, because it has a form. */
const REPORT_CARDS: Record<ReportKey, (reports: Reports, ownerHoursSlot: ReactNode) => ReactNode> = {
  commercial_revenue: (r) => <CommercialRevenueCard report={r.commercial_revenue} />,
  marketplace_inventory: (r) => <InventoryCard report={r.marketplace_inventory} />,
  buyer_seller_retention: (r) => <RetentionCard report={r.buyer_seller_retention} />,
  delivery_sla_refusals: (r) => <DeliveryCard report={r.delivery_sla_refusals} />,
  inspection_rates: (r) => <InspectionCard report={r.inspection_rates} />,
  disputes_refunds: (r) => <DisputesCard report={r.disputes_refunds} />,
  cash_settlement_reconciliation: (r) => <CashReconciliationCard report={r.cash_settlement_reconciliation} />,
  owner_time_capacity: (_r, slot) => slot && <div className="lg:col-span-2">{slot}</div>,
  anonymous_donations: (r) => <DonationsCard report={r.anonymous_donations} />,
};

/** The nine staff reports in their fixed order, hiding empty ones in the all view until expanded. */
export function ReportCardsGrid({ reports, selectedReport, ownerHoursSlot }: ReportCardsGridProps) {
  const [showEmpty, setShowEmpty] = useState(false);

  if (selectedReport !== 'all') {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {REPORT_CARDS[selectedReport](reports, ownerHoursSlot)}
      </div>
    );
  }

  const emptyKeys = REPORT_KEYS.filter((key) => !hasReportActivity(key, reports));
  const shown = REPORT_KEYS.filter((key) => showEmpty || hasReportActivity(key, reports));

  return (
    <div className="space-y-4">
      {emptyKeys.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-sunken px-4 py-3 text-caption text-ink-muted">
          <span>{emptyReportsLabel(emptyKeys.length)}</span>
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={showEmpty}
            onClick={() => setShowEmpty((prev) => !prev)}
          >
            {showEmpty ? 'إخفاء التقارير الفارغة' : 'عرض التقارير الفارغة'}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {shown.map((key) => (
          <Fragment key={key}>{REPORT_CARDS[key](reports, ownerHoursSlot)}</Fragment>
        ))}
      </div>
    </div>
  );
}
