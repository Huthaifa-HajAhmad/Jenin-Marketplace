import type { ReactNode } from 'react';
import type { StaffReportsBundle } from '@domain/reports/types';
import { Digits } from '@web/components/reports/report-card-parts';
import { Card, Money } from '@web/components/ui';

type Reports = StaffReportsBundle['reports'];

function Tile({ label, tone = 'plain', children }: { label: string; tone?: 'plain' | 'brand'; children: ReactNode }) {
  return (
    <div className={`min-w-0 rounded-tile p-3 ${tone === 'brand' ? 'bg-brand-soft' : 'bg-sunken'}`}>
      <div className={`text-caption ${tone === 'brand' ? 'text-brand' : 'text-ink-muted'}`}>{label}</div>
      <div className="mt-1 text-heading font-bold text-ink">{children}</div>
    </div>
  );
}

/** Compact top-line summary shown above the detailed reports. */
export function ReportsSummaryCard({ reports }: { reports: Reports }) {
  const commercial = reports.commercial_revenue;
  const inventory = reports.marketplace_inventory;
  return (
    <Card aria-label="ملخص المؤشرات" className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.25rem,34%)),1fr))] gap-2 lg:grid-cols-4">
        <Tile label="الطلبات المكتملة">
          <Digits>{commercial.completedPaidOrdersCount}</Digits>
        </Tile>
        <Tile label="صافي المبيعات">
          <Money agorot={commercial.netMerchandiseAgorot} />
        </Tile>
        <Tile label="صافي دخل المنصة" tone="brand">
          <Money agorot={commercial.netFeeRevenueAgorot} />
        </Tile>
        <Tile label="القطع المتاحة">
          <Digits>{inventory.availableListingsCount}</Digits>
        </Tile>
      </div>
    </Card>
  );
}
