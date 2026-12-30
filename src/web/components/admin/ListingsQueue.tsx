import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { ManagedIntakeForm } from '@web/components/admin/ManagedIntakeForm';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { Badge, Button, Input, Money, Segmented } from '@web/components/ui';
import { decideModerationListing, type fetchAdminModerationListings } from '@web/lib/api';
import { ARCHIVE_REASON_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

export type ModerationStatus = 'pending_review' | 'active' | 'rejected' | 'archived';
type ModerationListing = Awaited<ReturnType<typeof fetchAdminModerationListings>>['items'][number];

const STATUS_OPTIONS: ReadonlyArray<{ value: ModerationStatus; label: string }> = [
  { value: 'pending_review', label: 'بانتظار المراجعة' },
  { value: 'active', label: 'منشورة' },
  { value: 'rejected', label: 'مرفوضة' },
  { value: 'archived', label: 'مؤرشفة' },
];

function ListingSummary({ item, isPending }: { item: ModerationListing; isPending: boolean }) {
  return (
    <div className="flex gap-3">
      {item.thumbUrl && (
        <img src={item.thumbUrl} alt="" className="size-14 shrink-0 rounded-tile object-cover outline outline-1 -outline-offset-1 outline-black/10" />
      )}
      <div className="min-w-0 space-y-1">
        <p className="text-subhead font-semibold text-ink">
          <Link to={`/items/${item.id}`} className="text-inherit no-underline hover:underline">{item.titleAr}</Link>
        </p>
        <p>
          {item.sellerChannel === 'merchant' ? `محل (${item.shopName ?? item.sellerAlias})` : `شخصي (${item.sellerAlias})`}
          {' · '}
          {item.listingType === 'donation' ? 'تبرع' : <Money agorot={item.priceAgorot} />}
          {item.discountPct !== null && <> · خصم <bdi dir="ltr" className="tabular-nums">{item.discountPct}%</bdi></>}
        </p>
        {!isPending && item.archiveReason && (
          <Badge tone="neutral">{labelOrFallback(ARCHIVE_REASON_LABELS_AR, item.archiveReason)}</Badge>
        )}
      </div>
    </div>
  );
}

function ListingRow({
  item,
  isPending,
  onActionNotice,
}: {
  item: ModerationListing;
  isPending: boolean;
  onActionNotice: (message: string) => void;
}) {
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [intakeOpen, setIntakeOpen] = useState(false);
  const decide = useStaffAction((p: { decision: 'approve' | 'reject'; note?: string; markInspected?: boolean }) =>
    decideModerationListing(item.id, p).then((res) => {
      onActionNotice(
        p.decision === 'approve'
          ? 'تم اعتماد الإعلان ونشره.'
          : 'تم رفض الإعلان وإشعار البائع.',
      );
      return res;
    }),
  );
  const busy = decide.isPending;
  const photoCount = item.photoCount ?? (item.thumbUrl ? 1 : 0);
  const missingMeasurements = item.missingMeasurements ?? [];
  const needsIntake = item.serviceMode === 'managed' && (!item.managedIntakeAt || photoCount < 1 || missingMeasurements.length > 0);

  return (
    <QueueRow
      details={<ListingSummary item={item} isPending={isPending} />}
      actions={
        isPending && (
          <>
            {needsIntake ? (
              <Button size="sm" disabled={busy} aria-expanded={intakeOpen} onClick={() => setIntakeOpen((v) => !v)}>
                استلام وفحص خلّيها علينا وتفعيل
              </Button>
            ) : (
              <>
                <Button size="sm" disabled={busy} onClick={() => decide.mutate({ decision: 'approve' })}>
                  <Check className="size-4" aria-hidden="true" />
                  موافقة
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  disabled={busy}
                  onClick={() => decide.mutate({ decision: 'approve', markInspected: true })}
                >
                  موافقة + مفحوص
                </Button>
              </>
            )}
            <Button variant="danger" size="sm" disabled={busy} aria-expanded={rejectOpen} onClick={() => setRejectOpen((v) => !v)}>
              <X className="size-4" aria-hidden="true" />
              رفض
            </Button>
          </>
        )
      }
      footer={
        <>
          {intakeOpen && needsIntake && (
            <ManagedIntakeForm
              listingId={item.id}
              existingPhotoCount={photoCount}
              missingMeasurements={missingMeasurements}
              onCancel={() => setIntakeOpen(false)}
              onDone={() => onActionNotice('تم استلام القطعة وفحصها ونشر الإعلان.')}
            />
          )}
          {rejectOpen && isPending && (
            <div className="flex w-full flex-col gap-2 rounded-tile bg-sunken p-3 sm:flex-row sm:items-center">
              <Input
                aria-label="سبب رفض الإعلان"
                placeholder="سبب الرفض (اختياري)..."
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                className="flex-1"
              />
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => decide.mutate({ decision: 'reject', ...(rejectNote.trim() ? { note: rejectNote.trim() } : {}) })}
              >
                تأكيد الرفض
              </Button>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setRejectOpen(false)}>تراجع</Button>
            </div>
          )}
          <ErrorBanner message={decide.error?.message} />
        </>
      }
    />
  );
}

export function ListingsQueue({
  status,
  onStatusChange,
  items,
}: {
  status: ModerationStatus;
  onStatusChange: (status: ModerationStatus) => void;
  items: readonly ModerationListing[];
}) {
  const [limit, setLimit] = useState(8);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <QueueSection id="queue-listings" title="الإعلانات" count={items.length}>
      <Segmented label="حالة الإعلانات" value={status} onChange={onStatusChange} options={STATUS_OPTIONS} />
      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد إعلانات في هذه الحالة.</p>
      ) : (
        <>
          <QueueList>
            {items.slice(0, limit).map((item) => (
              <ListingRow key={item.id} item={item} isPending={status === 'pending_review'} onActionNotice={setNotice} />
            ))}
          </QueueList>
          {items.length > limit && (
            <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 10)} fullWidthOnMobile>
              عرض المزيد
            </Button>
          )}
        </>
      )}
    </QueueSection>
  );
}
