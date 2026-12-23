import { Check, X } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { Badge, Button, Money, Segmented } from '@web/components/ui';
import { decideModerationListing, recordManagedIntake, type fetchAdminModerationListings } from '@web/lib/api';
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
    <>
      <p className="m-0 text-subhead font-semibold text-ink">{item.titleAr}</p>
      <p className="m-0">
        {item.sellerChannel === 'merchant' ? `محل (${item.shopName ?? item.sellerAlias})` : `شخصي (${item.sellerAlias})`}
        {' · '}
        {item.listingType === 'donation' ? 'تبرع' : <Money agorot={item.priceAgorot} />}
        {item.discountPct !== null && <> · خصم <bdi dir="ltr" className="tabular-nums">{item.discountPct}%</bdi></>}
      </p>
      {!isPending && item.archiveReason && (
        <Badge tone="neutral">{labelOrFallback(ARCHIVE_REASON_LABELS_AR, item.archiveReason)}</Badge>
      )}
    </>
  );
}

function ListingRow({ item, isPending }: { item: ModerationListing; isPending: boolean }) {
  const decide = useStaffAction((p: { decision: 'approve' | 'reject'; markInspected?: boolean }) =>
    decideModerationListing(item.id, p),
  );
  const intake = useStaffAction(() => recordManagedIntake(item.id));
  const busy = decide.isPending || intake.isPending;
  const needsIntake = item.serviceMode === 'managed' && !item.managedIntakeAt;

  return (
    <QueueRow
      details={<ListingSummary item={item} isPending={isPending} />}
      actions={
        isPending && (
          <>
            {needsIntake ? (
              <Button size="sm" disabled={busy} onClick={() => intake.mutate()}>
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
            <Button variant="danger" size="sm" disabled={busy} onClick={() => decide.mutate({ decision: 'reject' })}>
              <X className="size-4" aria-hidden="true" />
              رفض
            </Button>
          </>
        )
      }
      footer={<ErrorBanner message={(decide.error ?? intake.error)?.message} />}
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
  return (
    <QueueSection id="queue-listings" title="الإعلانات" count={items.length}>
      <Segmented label="حالة الإعلانات" value={status} onChange={onStatusChange} options={STATUS_OPTIONS} />
      {items.length === 0 ? (
        <p className="m-0 text-caption text-ink-muted">لا توجد إعلانات في هذه الحالة.</p>
      ) : (
        <QueueList>
          {items.map((item) => <ListingRow key={item.id} item={item} isPending={status === 'pending_review'} />)}
        </QueueList>
      )}
    </QueueSection>
  );
}
