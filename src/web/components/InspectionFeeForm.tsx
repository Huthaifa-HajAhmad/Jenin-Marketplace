import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Button, Field, Input, Money, Select, cardClass } from '@web/components/ui';
import { collectInspectionFee, type InspectionRecordDto } from '@web/lib/api';
import { parseShekelsToAgorot } from '@web/lib/formatters';
import { invalidateAfterAdminMutation } from '@web/lib/query-keys';

type Props = { inspection: InspectionRecordDto; onReceipt: (reference: string) => void };

function useCollection({ inspection, onReceipt }: Props) {
  const qc = useQueryClient();
  // One key per form: a repeated tap or a retry returns the same receipt instead of charging twice.
  const [attempt] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (custodian: 'shop' | 'courier') =>
      collectInspectionFee(inspection.id, {
        custodian,
        actualCollectedAgorot: inspection.feeAgorot,
        idempotencyKey: `${attempt}:${custodian}`,
      }),
    onSuccess: ({ receiptRef }) => onReceipt(receiptRef),
    onSettled: () => invalidateAfterAdminMutation(qc),
  });
}

export function InspectionFeeForm(props: Props) {
  const { inspection } = props;
  if (inspection.feePayer !== 'requester') return null;
  if (inspection.feeCollectionStatus === 'collected_cash') {
    return (
      <p className="m-0 text-caption font-medium text-brand [overflow-wrap:anywhere]">
        تم التحصيل. رقم الإيصال: <bdi dir="ltr">{inspection.feeReceiptRef}</bdi>
      </p>
    );
  }
  if (inspection.feeCollectionStatus !== 'pending') return null;
  return <CashConfirmation {...props} />;
}

type CashHolder = '' | 'shop' | 'courier';

function AmountField({ amount, matches, onChange }: { amount: string; matches: boolean; onChange: (amount: string) => void }) {
  return (
    <div aria-live="polite">
      <Field label="المبلغ المستلم بالشيكل" error={amount && !matches ? 'يجب أن يطابق المبلغ رسوم الفحص.' : undefined}>
        {(control) => (
          <Input {...control} dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => onChange(e.target.value)} />
        )}
      </Field>
    </div>
  );
}

function CashHolderSelect({ holder, onChange }: { holder: CashHolder; onChange: (holder: CashHolder) => void }) {
  return (
    <Field label="مستلم النقد">
      {(control) => (
        <Select
          {...control}
          value={holder}
          onChange={(e) => onChange(e.target.value === 'shop' || e.target.value === 'courier' ? e.target.value : '')}
        >
          <option value="">اختر المستلم</option>
          <option value="shop">المحل</option>
          <option value="courier">المندوب</option>
        </Select>
      )}
    </Field>
  );
}

function CashReceivedCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-subhead text-ink">
      <input type="checkbox" className="size-5 shrink-0 accent-ink" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      أؤكد استلام المبلغ نقداً
    </label>
  );
}

/** A failed collection may still have gone through, so the error links to the payment review list. */
function CollectionError({ error }: { error: Error | null }) {
  return (
    <>
      <ErrorBanner message={error?.message} />
      {error && (
        <a href="#payment-review" className="text-caption font-medium text-ink underline underline-offset-4">
          مراجعة الدفعات
        </a>
      )}
    </>
  );
}

/** Staff type the amount, pick who holds the cash and tick a box. Changing the amount or holder clears the tick. */
function CashConfirmation(props: Props) {
  const { inspection } = props;
  const collection = useCollection(props);
  const [amount, setAmount] = useState('');
  const [holder, setHolder] = useState<CashHolder>('');
  const [confirmed, setConfirmed] = useState(false);
  if (collection.isSuccess) return null;

  const matches = parseShekelsToAgorot(amount) === inspection.feeAgorot;
  const ready = matches && confirmed && holder !== '' && !collection.isPending;

  return (
    <form
      className={cardClass('sunken', 'grid min-w-0 gap-3')}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) collection.mutate(holder);
      }}
    >
      <p className="m-0 text-subhead font-semibold text-ink">
        رسوم طالب الفحص: <Money agorot={inspection.feeAgorot} showDecimals />
      </p>
      <fieldset disabled={collection.isPending} className="m-0 grid min-w-0 gap-3 border-0 p-0">
        <legend className="sr-only">تحصيل رسوم الفحص</legend>
        <AmountField
          amount={amount}
          matches={matches}
          onChange={(value) => {
            setAmount(value);
            setConfirmed(false);
          }}
        />
        <CashHolderSelect
          holder={holder}
          onChange={(value) => {
            setHolder(value);
            setConfirmed(false);
          }}
        />
        <CashReceivedCheckbox checked={confirmed} onChange={setConfirmed} />
        <Button type="submit" disabled={!ready} fullWidthOnMobile>
          تسجيل رسوم الفحص
        </Button>
      </fieldset>
      <CollectionError error={collection.error} />
    </form>
  );
}
