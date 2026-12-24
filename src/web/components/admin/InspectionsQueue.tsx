import { useState } from 'react';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { InspectionFeeForm } from '@web/components/InspectionFeeForm';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { Badge, Button } from '@web/components/ui';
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
  const report = useStaffAction((p: { finding: Finding; reportNotes: string }) =>
    submitInspectionReport(inspection.id, p),
  );

  return (
    <QueueRow
      details={
        <>
          <p className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
            <span>{inspection.listingTitle} (<bdi dir="ltr">{inspection.sizeLabel}</bdi>)</span>
            <Badge tone="info">{labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}</Badge>
          </p>
          <p className="[overflow-wrap:anywhere]">رقم الفحص: <bdi dir="ltr">{shortReference(inspection.id)}</bdi></p>
        </>
      }
      actions={
        inspection.status === 'confirmed_reserved' &&
        FINDINGS.map(({ finding, label, notes, variant }) => (
          <Button
            key={finding}
            variant={variant}
            size="sm"
            disabled={report.isPending}
            onClick={() => report.mutate({ finding, reportNotes: notes })}
          >
            {label}
          </Button>
        ))
      }
      footer={
        <>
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
  const showReceipt =
    receipt && receipt.staff === userId && !items.some((item) => item.feeReceiptRef === receipt.ref);

  return (
    <QueueSection id="queue-inspections" title="طلبات الفحص ورسومها" count={items.length}>
      {showReceipt && (
        <NoticeBanner>
          تم تحصيل رسوم فحص {receipt.title}. رقم الإيصال: <bdi dir="ltr">{receipt.ref}</bdi>
        </NoticeBanner>
      )}
      <QueueList>
        {items.map((inspection) => (
          <InspectionRow
            key={inspection.id}
            inspection={inspection}
            staffReceipts={staffReceipts}
            onReceipt={(ref) => setReceipt({ staff: userId, title: inspection.listingTitle, ref })}
          />
        ))}
      </QueueList>
    </QueueSection>
  );
}
