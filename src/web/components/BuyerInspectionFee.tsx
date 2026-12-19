import type { InspectionRecordDto } from '@web/lib/api';
import { Money } from './Badges';

type Fee = Pick<InspectionRecordDto, 'feePayer' | 'feeAgorot' | 'feeCollectionStatus' | 'feeReceiptRef'>;

export function BuyerInspectionFee({ inspection }: { inspection: Fee }) {
  const { feePayer, feeCollectionStatus, feeAgorot, feeReceiptRef } = inspection;
  if (feeCollectionStatus === 'waived') return <p>إعفاء كامل من رسوم الفحص.</p>;
  if (!feePayer) return null;
  const amount = <Money agorot={feeAgorot} />;
  if (feePayer === 'seller') return <p>يتحمّل البائع رسوم الفحص {amount} بسبب عدم المطابقة.</p>;
  if (feeCollectionStatus === 'collected_cash') {
    return (
      <section tabIndex={0} aria-label={`إيصال رسوم الفحص ${feeReceiptRef ?? ""}`} className="break-all text-sm text-[#295b42]">
        تم استلام رسوم الفحص {amount} نقداً.
        {feeReceiptRef && <> رقم الإيصال: <bdi dir="ltr">{feeReceiptRef}</bdi></>}
      </section>
    );
  }
  if (feeCollectionStatus !== 'pending') return null;
  return <p>رسوم الفحص المستحقة عليك {amount} حتى لو تراجعت عن الشراء.</p>;
}
