import { useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { Badge, Button } from '@web/components/ui';
import {
  decideMerchant,
  resolveReport,
  type fetchAdminMerchants,
  type fetchAdminReports,
} from '@web/lib/api';
import { REPORT_REASON_LABELS_AR, REPORT_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

type Merchant = Awaited<ReturnType<typeof fetchAdminMerchants>>['items'][number];
type Report = Awaited<ReturnType<typeof fetchAdminReports>>['items'][number];

function MerchantRow({ merchant }: { merchant: Merchant }) {
  const decide = useStaffAction((decision: 'approve' | 'reject') => decideMerchant(merchant.id, decision));
  return (
    <QueueRow
      details={
        <>
          <p className="m-0 text-subhead font-semibold text-ink">{merchant.shopName}</p>
          <p className="m-0">
            {merchant.aliasName} · {merchant.area}
            {merchant.merchantProofNote && ` — ${merchant.merchantProofNote}`}
          </p>
        </>
      }
      actions={
        <>
          <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate('approve')}>اعتماد المحل</Button>
          <Button variant="danger" size="sm" disabled={decide.isPending} onClick={() => decide.mutate('reject')}>رفض</Button>
        </>
      }
      footer={<ErrorBanner message={decide.error?.message} />}
    />
  );
}

export function MerchantsQueue({ items }: { items: readonly Merchant[] }) {
  return (
    <QueueSection id="queue-merchants" title="طلبات اعتماد المحلات" count={items.length}>
      <QueueList>{items.map((merchant) => <MerchantRow key={merchant.id} merchant={merchant} />)}</QueueList>
    </QueueSection>
  );
}

function ReportSummary({ report, isOpen }: { report: Report; isOpen: boolean }) {
  return (
    <>
      <p className="m-0 flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
        {report.listingTitle}
        <Badge tone={isOpen ? 'accent' : 'neutral'}>{labelOrFallback(REPORT_STATUS_LABELS_AR, report.status)}</Badge>
      </p>
      <p className="m-0">
        {labelOrFallback(REPORT_REASON_LABELS_AR, report.reason)}
        {report.details && ` — ${report.details}`}
      </p>
    </>
  );
}

function ReportRow({ report }: { report: Report }) {
  const [flagSeller, setFlagSeller] = useState(false);
  const resolve = useStaffAction((p: { resolution: 'dismissed' | 'action_taken'; archiveListing?: boolean }) =>
    resolveReport(report.id, {
      resolution: p.resolution,
      note: p.resolution === 'action_taken' ? 'تمت معالجة البلاغ وإيقاف الإعلان' : 'تمت المراجعة ولا توجد مخالفة',
      archiveListing: p.archiveListing,
      flagSeller: p.resolution === 'action_taken' ? flagSeller : undefined,
    }),
  );
  const isOpen = report.status === 'open';
  return (
    <QueueRow
      details={<ReportSummary report={report} isOpen={isOpen} />}
      actions={
        isOpen && (
          <>
            <label className="flex min-h-11 items-center gap-2 text-caption text-ink">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-ink"
                checked={flagSeller}
                disabled={resolve.isPending}
                onChange={(e) => setFlagSeller(e.target.checked)}
              />
              وضع علامة على البائع
            </label>
            <Button
              variant="danger"
              size="sm"
              disabled={resolve.isPending}
              onClick={() => resolve.mutate({ resolution: 'action_taken', archiveListing: true })}
            >
              أرشفة الإعلان
            </Button>
            <Button variant="secondary" size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ resolution: 'dismissed' })}>
              رفض البلاغ
            </Button>
          </>
        )
      }
      footer={<ErrorBanner message={resolve.error?.message} />}
    />
  );
}

export function ReportsQueue({ items }: { items: readonly Report[] }) {
  const openCount = items.filter((report) => report.status === 'open').length;
  return (
    <QueueSection id="queue-reports" title="البلاغات" count={openCount}>
      <QueueList>{items.map((report) => <ReportRow key={report.id} report={report} />)}</QueueList>
    </QueueSection>
  );
}
