import type { InspectionRecordDto } from '@web/lib/api';
import { Money } from '@web/components/ui';

type Fee = Pick<InspectionRecordDto, 'feePayer' | 'feeAgorot' | 'feeCollectionStatus' | 'feeReceiptRef'>;

const NOTE_CLASS = 'm-0 text-caption text-ink-muted';

export function BuyerInspectionFee({ inspection }: { inspection: Fee }) {
  const { feePayer, feeCollectionStatus, feeAgorot, feeReceiptRef } = inspection;
  if (feeCollectionStatus === 'waived') return <p className={NOTE_CLASS}>إعفاء كامل من رسوم الفحص.</p>;
  if (!feePayer) return null;
  const amount = <Money agorot={feeAgorot} />;
  if (feePayer === 'seller') return <p className={NOTE_CLASS}>يتحمّل البائع رسوم الفحص {amount} بسبب عدم المطابقة.</p>;
  if (feeCollectionStatus === 'collected_cash') {
    return (
      <section
        tabIndex={0}
        aria-label={`إيصال رسوم الفحص ${feeReceiptRef ?? ''}`}
        className="rounded-tile bg-brand-soft p-3 text-caption font-medium text-brand [overflow-wrap:anywhere]"
      >
        تم استلام رسوم الفحص {amount} نقداً.
        {feeReceiptRef && <> رقم الإيصال: <bdi dir="ltr">{feeReceiptRef}</bdi></>}
      </section>
    );
  }
  if (feeCollectionStatus !== 'pending') return null;
  return <p className={`${NOTE_CLASS} font-medium text-accent`}>رسوم الفحص المستحقة عليك {amount} حتى لو تراجعت عن الشراء.</p>;
}
