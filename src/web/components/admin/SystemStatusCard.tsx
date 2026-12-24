import type { ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, TriangleAlert } from 'lucide-react';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Badge, Button, Card, Disclosure, Money } from '@web/components/ui';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { formatCount, formatPalestineDateTime } from '@web/lib/formatters';
import { downloadAdminBackup, fetchAdminSystemStatus } from '@web/lib/pilot-ops-api';
import { queryKeys } from '@web/lib/query-keys';

const MEGABYTE = 1024 * 1024;
/** The free hosting volume holds 0.5 GB for the database and the photos together. */
const STORAGE_CAP_BYTES = 500 * MEGABYTE;
const STORAGE_WARNING_RATIO = 0.8;

const SIZE_NUMBER_FORMAT = new Intl.NumberFormat('ar-PS-u-nu-latn', { maximumFractionDigits: 1 });

function renderBytesAr(bytes: number): ReactNode {
  const mb = bytes / MEGABYTE;
  if (mb >= 1024) return <><Ltr>{SIZE_NUMBER_FORMAT.format(mb / 1024)}</Ltr> ج.ب</>;
  return <><Ltr>{SIZE_NUMBER_FORMAT.format(mb)}</Ltr> م.ب</>;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${formatCount(days)} يوم و${formatCount(hours)} ساعة`;
  if (hours > 0) return `${formatCount(hours)} ساعة و${formatCount(minutes)} دقيقة`;
  return `${formatCount(minutes)} دقيقة`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5 rounded-tile bg-sunken p-3">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="text-subhead font-semibold text-ink">{children}</dd>
    </div>
  );
}

function Ltr({ children }: { children: ReactNode }) {
  return <bdi dir="ltr" className="tabular-nums">{children}</bdi>;
}

type SystemStatus = Awaited<ReturnType<typeof fetchAdminSystemStatus>>;

const BACKUP_STALE_MS = 24 * 60 * 60 * 1000;

function isBackupStale(lastBackupAt: string | null): boolean {
  if (!lastBackupAt) return true;
  const ms = Date.parse(lastBackupAt);
  return !Number.isFinite(ms) || Date.now() - ms > BACKUP_STALE_MS;
}

function SystemFacts({ data }: { data: SystemStatus }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] gap-2 lg:grid-cols-3">
      <Fact label="الإصدار"><Ltr>{data.version}</Ltr></Fact>
      <Fact label="توثيق واتساب">{data.whatsappAutoVerifyConfigured ? 'تلقائي عبر واتساب' : 'يدوي عبر الإدارة'}</Fact>
      <Fact label="تهيئة المشرف">{data.bootstrapTokenConfigured ? 'مفعّلة' : 'غير مفعّلة'}</Fact>
      <Fact label="إشعارات الجهاز">{data.pushConfigured ? 'مفعّلة' : 'غير مفعّلة'}</Fact>
      <Fact label="مدة التشغيل">{formatUptime(data.uptimeSeconds)}</Fact>
      <Fact label="قاعدة البيانات">{renderBytesAr(data.dbSizeBytes)}</Fact>
      <Fact label="الصور المرفوعة">{renderBytesAr(data.uploadsBytes)}</Fact>
      {data.operationalConfig && (
        <>
          <Fact label="رسوم الطرد الافتراضية"><Money agorot={data.operationalConfig.parcelDeliveryFeeAgorot} /></Fact>
          <Fact label="رسوم التحويل البنكي"><Money agorot={data.operationalConfig.bankTransferFeeAgorot} /></Fact>
        </>
      )}
      {data.diskFreeBytes !== null && data.diskTotalBytes !== null && (
        <Fact label="المتاح على القرص">{renderBytesAr(data.diskFreeBytes)}</Fact>
      )}
    </dl>
  );
}

function LastBackup({ lastBackupAt }: { lastBackupAt: string | null }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
      <span>آخر نسخة احتياطية: {lastBackupAt ? formatPalestineDateTime(lastBackupAt) : 'لا توجد نسخة بعد'}</span>
      {isBackupStale(lastBackupAt) && <Badge tone="accent" icon={TriangleAlert}>يلزم نسخ احتياطي</Badge>}
    </p>
  );
}

/** How much of the 500 MB volume is used, with a warning from 80%. */
function StorageUsage({ data }: { data: SystemStatus }) {
  const usedBytes = data.dataDirBytes ?? data.dbSizeBytes + data.uploadsBytes;
  const usedRatio = usedBytes / STORAGE_CAP_BYTES;
  const nearCap = usedRatio >= STORAGE_WARNING_RATIO;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
        <span>
          التخزين المستخدم {renderBytesAr(usedBytes)} من <Ltr>500</Ltr> م.ب
        </span>
        {nearCap && <Badge tone="accent" icon={TriangleAlert}>اقترب من الحد</Badge>}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
        <div
          className={`h-full rounded-full ${nearCap ? 'bg-accent' : 'bg-brand'}`}
          style={{ width: `${Math.min(100, Math.round(usedRatio * 100))}%` }}
        />
      </div>
    </div>
  );
}

export function SystemStatusCard({ userId }: { userId: string | null }) {
  const status = useQuery({
    queryKey: [...queryKeys.adminSystemStatus(), userId],
    queryFn: fetchAdminSystemStatus,
  });
  const backup = useMutation({ mutationFn: downloadAdminBackup });
  const data = status.data;

  return (
    <Card id="queue-system" aria-labelledby="queue-system-title" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="queue-system-title" className="text-heading font-semibold text-ink">حالة النظام والنسخ الاحتياطي</h2>
        <Button variant="secondary" size="sm" disabled={backup.isPending} onClick={() => backup.mutate()}>
          <Download className="size-4" aria-hidden="true" />
          تحميل نسخة كاملة
        </Button>
      </div>
      {/* Holds the place of the facts, so the buttons further down do not move under a finger. */}
      {status.isPending && <Skeleton className="h-28" />}

      {data && (
        <>
          <LastBackup lastBackupAt={data.lastBackupAt} />
          <StorageUsage data={data} />
          <Disclosure label="تفاصيل النظام"><SystemFacts data={data} /></Disclosure>
        </>
      )}

      {backup.isSuccess && <NoticeBanner>تم تنزيل النسخة الاحتياطية.</NoticeBanner>}
      <ErrorBanner message={(status.error ?? backup.error)?.message} />
    </Card>
  );
}
