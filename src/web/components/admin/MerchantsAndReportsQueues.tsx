import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { Badge, Button, Input } from '@web/components/ui';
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
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const decide = useStaffAction((p: { decision: 'approve' | 'reject'; note?: string }) =>
    decideMerchant(merchant.id, p.decision, p.note),
  );
  return (
    <QueueRow
      details={
        <>
          <p className="text-subhead font-semibold text-ink">{merchant.shopName}</p>
          <p>
            {merchant.aliasName} · {merchant.area}
            {merchant.merchantProofNote && ` — ${merchant.merchantProofNote}`}
          </p>
        </>
      }
      actions={
        <>
          <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'approve' })}>اعتماد المحل</Button>
          <Button variant="danger" size="sm" disabled={decide.isPending} aria-expanded={rejectOpen} onClick={() => setRejectOpen((v) => !v)}>رفض</Button>
        </>
      }
      footer={
        <>
          {rejectOpen && (
            <div className="flex w-full flex-col gap-2 rounded-tile bg-sunken p-3 sm:flex-row sm:items-center">
              <Input aria-label="سبب رفض المحل" placeholder="سبب الرفض (يظهر لصاحب المحل)..." value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} className="flex-1" />
              <Button variant="danger" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'reject', note: rejectNote })}>تأكيد الرفض</Button>
              <Button variant="secondary" size="sm" disabled={decide.isPending} onClick={() => setRejectOpen(false)}>تراجع</Button>
            </div>
          )}
          <ErrorBanner message={decide.error?.message} />
        </>
      }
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
    <div className="flex gap-3">
      {report.thumbUrl && (
        <img src={report.thumbUrl} alt="" className="size-12 shrink-0 rounded-tile object-cover outline outline-1 -outline-offset-1 outline-black/10" />
      )}
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
          <Link to={`/items/${report.listingId}`} className="text-inherit no-underline hover:underline">{report.listingTitle}</Link>
          <Badge tone={isOpen ? 'accent' : 'neutral'}>{labelOrFallback(REPORT_STATUS_LABELS_AR, report.status)}</Badge>
        </p>
        <p>
          {labelOrFallback(REPORT_REASON_LABELS_AR, report.reason)}
          {report.details && ` — ${report.details}`}
        </p>
      </div>
    </div>
  );
}

function ReportRow({ report, onNotice }: { report: Report; onNotice: (message: string) => void }) {
  const [flagSeller, setFlagSeller] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const resolve = useStaffAction((p: { resolution: 'dismissed' | 'action_taken'; archiveListing?: boolean }) =>
    resolveReport(report.id, {
      resolution: p.resolution,
      note: p.resolution === 'action_taken' ? 'تمت معالجة البلاغ وإيقاف الإعلان' : 'تمت المراجعة ولا توجد مخالفة',
      archiveListing: p.archiveListing,
      flagSeller: p.resolution === 'action_taken' ? flagSeller : undefined,
    }).then((res) => {
      onNotice(p.resolution === 'action_taken' ? 'تمت معالجة البلاغ وأُرشف الإعلان.' : 'أُغلق البلاغ دون اتخاذ إجراء.');
      return res;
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
              aria-expanded={confirmArchive}
              onClick={() => setConfirmArchive((v) => !v)}
            >
              أرشفة الإعلان
            </Button>
            <Button variant="secondary" size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ resolution: 'dismissed' })}>
              رفض البلاغ
            </Button>
          </>
        )
      }
      footer={
        <>
          {confirmArchive && isOpen && (
            <div className="flex w-full flex-wrap items-center gap-2 rounded-tile bg-sunken p-3">
              <p className="flex-1 text-caption text-ink">سيُؤرشف الإعلان فوراً{flagSeller ? ' وتُوضع علامة على البائع' : ''}.</p>
              <Button variant="danger" size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ resolution: 'action_taken', archiveListing: true })}>تأكيد الأرشفة</Button>
              <Button variant="secondary" size="sm" disabled={resolve.isPending} onClick={() => setConfirmArchive(false)}>تراجع</Button>
            </div>
          )}
          <ErrorBanner message={resolve.error?.message} />
        </>
      }
    />
  );
}

export function ReportsQueue({ items }: { items: readonly Report[] }) {
  const openCount = items.filter((report) => report.status === 'open').length;
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <QueueSection id="queue-reports" title="البلاغات" count={openCount}>
      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      <QueueList>{items.map((report) => <ReportRow key={report.id} report={report} onNotice={setNotice} />)}</QueueList>
    </QueueSection>
  );
}
