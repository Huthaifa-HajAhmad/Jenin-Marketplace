import { BarChart3, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError, InlineNotice } from '@web/components/InlineMessages';
import { OwnerHoursSection } from '@web/components/reports/OwnerHoursSection';
import { PeriodFilter, ReportPicker } from '@web/components/reports/ReportFilters';
import { ReportCardsGrid } from '@web/components/reports/ReportCardsGrid';
import { ReportsSummaryCard } from '@web/components/reports/ReportsSummaryCard';
import { useReportsPage, type ReportsPageState } from '@web/components/reports/use-reports-page';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';

function ReportsHeader() {
  return (
    <header className="flex items-center gap-2.5">
      <BarChart3 className="size-6 shrink-0 text-brand" aria-hidden="true" />
      <h1 className="text-title font-bold text-ink">تقارير التشغيل</h1>
    </header>
  );
}

function StaffOnly() {
  return (
    <div className="space-y-6">
      <ReportsHeader />
      <Card>
        <EmptyState
          icon={Lock}
          title="صلاحيات الإدارة مطلوبة"
          action={
            <Link to={SIGN_IN_AND_RETURN} className={buttonClass({ variant: 'primary' })}>
              تسجيل الدخول بحساب الإدارة
            </Link>
          }
        />
      </Card>
    </div>
  );
}

function ReportsBody({ page }: { page: ReportsPageState }) {
  const { reports, createHour, deleteHour } = page;
  if (reports.isLoading) {
    return (
      <p role="status" className="text-body text-ink-muted">
        جارٍ تحميل التقارير التشغيلية...
      </p>
    );
  }
  if (!reports.data) return null;
  return (
    <div className="space-y-4">
      <ReportsSummaryCard reports={reports.data.reports} />
      <ReportCardsGrid
        reports={reports.data.reports}
        selectedReport={page.selectedReport}
        ownerHoursSlot={
          <OwnerHoursSection
            report={reports.data.reports.owner_time_capacity}
            entries={page.hours.data?.entries ?? []}
            canManageHours={page.isAdmin}
            isSubmitting={createHour.isPending}
            isDeletingId={deleteHour.isPending ? (deleteHour.variables ?? null) : null}
            onCreateEntry={(payload) => createHour.mutateAsync(payload)}
            onDeleteEntry={(entryId) => deleteHour.mutate(entryId)}
          />
        }
      />
    </div>
  );
}

/** Staff-only operating reports for a chosen period, including the owner's working hours. */
export function ReportsPage() {
  const page = useReportsPage();
  if (page.me.isLoading) {
    return (
      <p role="status" className="text-body text-ink-muted">
        جارٍ التحقق من صلاحيات الإدارة...
      </p>
    );
  }
  if (!page.isStaff) return <StaffOnly />;
  const error = page.errorMsg || (page.reports.error as Error | null)?.message;
  return (
    <div className="space-y-6">
      <ReportsHeader />
      <Card className="space-y-4">
        <PeriodFilter period={page.period} />
        <ReportPicker selected={page.selectedReport} onSelect={page.setSelectedReport} />
      </Card>
      {page.notice && <InlineNotice>{page.notice}</InlineNotice>}
      {error && <InlineError>{error}</InlineError>}
      <ReportsBody page={page} />
    </div>
  );
}
