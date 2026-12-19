import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { collectInspectionFee, type InspectionRecordDto } from '@web/lib/api';
import { Money } from './Badges';

type Props = { inspection: InspectionRecordDto; onReceipt: (reference: string) => void };

function useCollection({ inspection, onReceipt }: Props) {
  const qc = useQueryClient();
  const [attempt] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (custodian: 'shop' | 'courier') => {
      const payment = { custodian, actualCollectedAgorot: inspection.feeAgorot, idempotencyKey: attempt + ':' + custodian };
      return collectInspectionFee(inspection.id, payment);
    },
    onSuccess: ({ receiptRef }) => {
      onReceipt(receiptRef);
      qc.invalidateQueries({ queryKey: ['staff-reports'] });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['payment-review'] });
      return qc.invalidateQueries({ queryKey: ['admin-inspections'] });
    },
  });
}

export function InspectionFeeForm(props: Props) {
  const { inspection } = props;
  if (inspection.feePayer !== 'requester') return null;
  if (inspection.feeCollectionStatus === 'collected_cash') {
    return <p className="text-sm break-all">تم التحصيل. رقم الإيصال: <bdi dir="ltr">{inspection.feeReceiptRef}</bdi></p>;
  }
  if (inspection.feeCollectionStatus !== 'pending') return null;
  return <CashConfirmation {...props} />;
}

function CashConfirmation(props: Props) {
  const { inspection } = props;
  const collection = useCollection(props);
  const errorId = useId();
  const [amount, setAmount] = useState('');
  const [holder, setHolder] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  if (collection.isSuccess) return null;
  const matches = parseShekelsToAgorot(amount) === inspection.feeAgorot;
  const ready = matches && confirmed && !collection.isPending;
  return (
    <form className="min-w-0 space-y-2 text-sm" onSubmit={event => {
      event.preventDefault();
      if (ready && (holder === 'shop' || holder === 'courier')) collection.mutate(holder);
    }}>
      <div>رسوم طالب الفحص: <Money agorot={inspection.feeAgorot} /></div>
      <fieldset disabled={collection.isPending} className="grid min-w-0 gap-2">
        <legend>تحصيل رسوم الفحص</legend>
        <label>المبلغ المستلم بالشيكل
          <input className="block w-full rounded border bg-white p-2" inputMode="decimal" dir="ltr"
            aria-invalid={Boolean(amount) && !matches} aria-describedby={errorId}
            value={amount} onChange={e => { setAmount(e.target.value); setConfirmed(false); }} />
        </label>
        <span id={errorId} aria-live="polite">{amount && !matches && 'يجب أن يطابق المبلغ رسوم الفحص.'}</span>
        <label>مستلم النقد
          <select className="block w-full rounded border bg-white p-2" value={holder}
            onChange={e => { setHolder(e.target.value); setConfirmed(false); }}>
            <option value="">اختر المستلم</option>
            <option value="shop">المحل</option>
            <option value="courier">المندوب</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          أؤكد استلام المبلغ نقداً
        </label>
        <button disabled={!ready || !holder} className="rounded bg-[#295b42] p-2 text-white disabled:opacity-50">
          تسجيل رسوم الفحص
        </button>
      </fieldset>
      {collection.error && <p role="alert">{collection.error.message}{' '}
        <a href="#payment-review" className="underline">مراجعة الدفعات</a></p>}
    </form>
  );
}
