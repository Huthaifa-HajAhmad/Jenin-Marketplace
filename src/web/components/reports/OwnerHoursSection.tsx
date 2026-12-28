import type { ReactNode } from 'react';
import { Clock } from 'lucide-react';
import {
  OWNER_HOUR_CATEGORY_LABELS_AR,
  REPORT_TITLES_AR,
  type OwnerHourEntryDto,
  type OwnerTimeCapacityReport,
} from '@domain/reports/types';
import { OwnerHourForm } from '@web/components/reports/OwnerHourForm';
import { OwnerHourLog } from '@web/components/reports/OwnerHourLog';
import { Digits } from '@web/components/reports/report-card-parts';
import type { OwnerHourPayload } from '@web/components/reports/use-owner-hour-form';
import { Card, Money } from '@web/components/ui';

interface OwnerHoursSectionProps {
  report: OwnerTimeCapacityReport;
  entries: OwnerHourEntryDto[];
  canManageHours?: boolean;
  isSubmitting: boolean;
  isDeletingId: string | null;
  onCreateEntry: (payload: OwnerHourPayload) => Promise<unknown>;
  onDeleteEntry: (entryId: string) => void;
}

function SummaryTile({ label, tone = 'plain', children }: { label: string; tone?: 'plain' | 'brand' | 'muted'; children: ReactNode }) {
  return (
    <div className={`rounded-tile ${tone === 'brand' ? 'bg-brand-soft' : 'bg-sunken'} p-3`}>
      <div className={`text-caption ${tone === 'brand' ? 'text-brand' : 'text-ink-muted'}`}>{label}</div>
      <div className={`mt-1 text-heading font-bold ${tone === 'muted' ? 'text-ink-muted' : 'text-ink'}`}>{children}</div>
    </div>
  );
}

/** Hours worked, income, earnings per hour and expenses for the chosen period. */
function CapacitySummary({ report }: { report: OwnerTimeCapacityReport }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <SummaryTile label="ساعات التشغيل">
        <Digits>{report.ownerHours}</Digits> ساعة
      </SummaryTile>
      <SummaryTile label="الدخل التشغيلي الصافي" tone="brand">
        <Money agorot={report.operatingIncomeAgorot} />
      </SummaryTile>
      <SummaryTile label="العائد لكل ساعة">
        {report.earningsPerOwnerHourAgorot !== null ? <Money agorot={report.earningsPerOwnerHourAgorot} /> : 'غير محسوب'}
      </SummaryTile>
      <SummaryTile label="إجمالي المصاريف">
        <Money agorot={report.totalExpensesAgorot} />
      </SummaryTile>
      <SummaryTile label="متوسط الوقت لكل طلب">
        {report.minutesPerCompletedOrder !== null ? (
          <>
            <Digits>{report.minutesPerCompletedOrder}</Digits> دقيقة
          </>
        ) : (
          'غير متوفر'
        )}
      </SummaryTile>
      <SummaryTile label="التطوير التطوعي" tone="muted">
        <Digits>{report.volunteerDevHours}</Digits> ساعة
      </SummaryTile>
    </div>
  );
}

function CategoryBreakdown({ byCategory }: { byCategory: OwnerTimeCapacityReport['byCategory'] }) {
  if (byCategory.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <h3 className="text-subhead font-bold text-ink">توزيع الساعات حسب النشاط</h3>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {byCategory.map((cat) => (
          <div key={cat.category} className="flex items-center justify-between gap-2 rounded-tile bg-sunken p-3 text-caption">
            <span className="font-medium text-ink">{OWNER_HOUR_CATEGORY_LABELS_AR[cat.category]}</span>
            <span className="shrink-0 font-semibold text-ink">
              <Digits>{cat.hours}</Digits> ساعة
              {cat.expenseAgorot > 0 && (
                <>
                  {' '}
                  • <Money agorot={cat.expenseAgorot} />
                </>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Report 8: the owner's working time, what it earns per hour, and the form and log to record it. */
export function OwnerHoursSection({ report, entries, canManageHours = true, isSubmitting, isDeletingId, onCreateEntry, onDeleteEntry }: OwnerHoursSectionProps) {
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <h2 className="text-heading font-bold text-ink">{REPORT_TITLES_AR.owner_time_capacity}</h2>
        </div>
        <span className="text-caption text-ink-muted">يُفصل وقت التطوير التطوعي عن ساعات التشغيل</span>
      </div>
      <CapacitySummary report={report} />
      <CategoryBreakdown byCategory={report.byCategory} />
      {canManageHours && (
        <>
          <OwnerHourForm isSubmitting={isSubmitting} onCreateEntry={onCreateEntry} />
          <OwnerHourLog entries={entries} isDeletingId={isDeletingId} onDeleteEntry={onDeleteEntry} />
        </>
      )}
    </Card>
  );
}
