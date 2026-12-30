import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isActionableInspection } from '@web/components/admin/admin-queue-layout';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { InspectionFeeForm } from '@web/components/InspectionFeeForm';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { Badge, Button, Disclosure, Input } from '@web/components/ui';
import { collectInspectionFee, submitInspectionReport, type InspectionRecordDto } from '@web/lib/api';
import { INSPECTION_STATUS_LABELS_AR, labelOrFallback, shortReference } from '@web/lib/formatters';

type Finding = 'match' | 'disclosed_flaw' | 'material_mismatch';

const FINDINGS: ReadonlyArray<{ finding: Finding; label: string; notes: string; variant: 'primary' | 'secondary' | 'danger' }> = [
  { finding: 'match', label: 'مطابقة للوصف', notes: 'القطعة مطابقة للوصف والقياسات.', variant: 'primary' },
  { finding: 'disclosed_flaw', label: 'مطابقة مع عيوب معلنة', notes: 'القطعة مطابقة للوصف مع العيوب المعلنة.', variant: 'secondary' },
  { finding: 'material_mismatch', label: 'عدم مطابقة جوهري', notes: 'يوجد اختلاف جوهري في القياس أو الحالة.', variant: 'danger' },
];

/** Staff who collect cash themselves record a receipt; otherwise the usual fee form is shown. */
function InspectionFeeFooter({ inspection, staffReceipts, onReceipt }: {
  inspection: InspectionRecordDto;
  staffReceipts: boolean;
  onReceipt: (ref: string) => void;
}) {
  const collectsWithReceipt =
    staffReceipts && inspection.feePayer === 'requester' && inspection.feeCollectionStatus === 'pending';
  if (!collectsWithReceipt) return <InspectionFeeForm inspection={inspection} onReceipt={onReceipt} />;
  return (
    <StaffReceipt
      label="تسجيل رسوم الفحص"
      amount={inspection.feeAgorot}
      chooseCustodian
      record={(receiptRef, custodian) =>
        collectInspectionFee(inspection.id, {
          receiptRef,
          custodian,
          actualCollectedAgorot: inspection.feeAgorot,
        })
      }
    />
  );
}

function InspectionRow({
  inspection,
  staffReceipts,
  onReceipt,
}: {
  inspection: InspectionRecordDto;
  staffReceipts: boolean;
  onReceipt: (ref: string) => void;
}) {
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [mismatchNotes, setMismatchNotes] = useState('يوجد اختلاف جوهري في القياس أو الحالة.');
  const report = useStaffAction((p: { finding: Finding; reportNotes: string }) =>
    submitInspectionReport(inspection.id, p),
  );

  return (
    <QueueRow
      details={
        <div className="flex gap-3">
          {inspection.thumbUrl && (
            <img src={inspection.thumbUrl} alt="" className="size-12 shrink-0 rounded-tile object-cover outline outline-1 -outline-offset-1 outline-black/10" />
          )}
          <div className="min-w-0 space-y-1">
            <p className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
              <Link to={`/items/${inspection.listingId}`} className="text-inherit no-underline hover:underline">
                {inspection.listingTitle} (<bdi dir="ltr">{inspection.sizeLabel}</bdi>)
              </Link>
              <Badge tone="info">{labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}</Badge>
            </p>
            <p className="[overflow-wrap:anywhere]">رقم الفحص: <bdi dir="ltr">{shortReference(inspection.id)}</bdi></p>
          </div>
        </div>
      }
      actions={
        inspection.status === 'confirmed_reserved' &&
        FINDINGS.map(({ finding, label, notes, variant }) => (
          <Button
            key={finding}
            variant={variant}
            size="sm"
            disabled={report.isPending}
            aria-expanded={finding === 'material_mismatch' ? mismatchOpen : undefined}
            onClick={() => finding === 'material_mismatch' ? setMismatchOpen((v) => !v) : report.mutate({ finding, reportNotes: notes })}
          >
            {label}
          </Button>
        ))
      }
      footer={
        <>
          {mismatchOpen && inspection.status === 'confirmed_reserved' && (
            <div className="flex w-full flex-col gap-2 rounded-tile bg-sunken p-3 sm:flex-row sm:items-center">
              <Input
                aria-label="ملاحظات عدم المطابقة"
                value={mismatchNotes}
                onChange={(e) => setMismatchNotes(e.target.value)}
                className="flex-1"
              />
              <Button
                variant="danger"
                size="sm"
                disabled={report.isPending || mismatchNotes.trim().length < 3}
                onClick={() => report.mutate({ finding: 'material_mismatch', reportNotes: mismatchNotes.trim() })}
              >
                تأكيد عدم المطابقة
              </Button>
              <Button variant="secondary" size="sm" disabled={report.isPending} onClick={() => setMismatchOpen(false)}>تراجع</Button>
            </div>
          )}
          <InspectionFeeFooter inspection={inspection} staffReceipts={staffReceipts} onReceipt={onReceipt} />
          <ErrorBanner message={report.error?.message} />
        </>
      }
    />
  );
}

export function InspectionsQueue({
  items,
  staffReceipts,
  userId,
}: {
  items: readonly InspectionRecordDto[];
  staffReceipts: boolean;
  userId: string | null;
}) {
  const [receipt, setReceipt] = useState<{ staff: string | null; title: string; ref: string }>();
  const openItems = items.filter(isActionableInspection);
  const finishedItems = items.filter((item) => !isActionableInspection(item));
  const showReceipt =
    receipt && receipt.staff === userId && !openItems.some((item) => item.feeReceiptRef === receipt.ref);
  const renderList = (rows: readonly InspectionRecordDto[]) => (
    <QueueList>
      {rows.map((inspection) => (
        <InspectionRow
          key={inspection.id}
          inspection={inspection}
          staffReceipts={staffReceipts}
          onReceipt={(ref) => setReceipt({ staff: userId, title: inspection.listingTitle, ref })}
        />
      ))}
    </QueueList>
  );

  return (
    <QueueSection id="queue-inspections" title="طلبات الفحص ورسومها" count={openItems.length}>
      {showReceipt && (
        <NoticeBanner>
          تم تحصيل رسوم فحص {receipt.title}. رقم الإيصال: <bdi dir="ltr">{receipt.ref}</bdi>
        </NoticeBanner>
      )}
      {openItems.length > 0 ? renderList(openItems) : (
        <p className="text-caption text-ink-muted">لا توجد طلبات فحص تنتظر إجراءً.</p>
      )}
      {finishedItems.length > 0 && (
        <Disclosure label={<>فحوصات منتهية أو محصّلة (<bdi dir="ltr" className="tabular-nums">{finishedItems.length}</bdi>)</>}>
          {renderList(finishedItems)}
        </Disclosure>
      )}
    </QueueSection>
  );
}
