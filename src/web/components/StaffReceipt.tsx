import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Button, Field, Input, Money, Select, cardClass } from '@web/components/ui';
import { useStaffReceipt, type Custodian, type ReceiptChannel, type StaffReceiptState } from '@web/components/use-staff-receipt';

type Props = {
  label: string;
  amount: number;
  method?: ReceiptChannel;
  cashOnly?: boolean;
  chooseCustodian?: boolean;
  defaultCustodian?: Custodian;
  record: (receipt: string, custodian: Custodian) => Promise<unknown>;
};

function ChannelSelect({ receipt, locked }: { receipt: StaffReceiptState; locked: boolean }) {
  return (
    <Field label="طريقة الدفع">
      {(control) => (
        <Select
          {...control}
          disabled={locked}
          value={receipt.effectiveChannel}
          onChange={(e) => receipt.changeChannel(e.target.value === 'bank' ? 'bank' : 'cash')}
        >
          <option value="cash">نقداً</option>
          <option value="bank">دفع إلكتروني موثّق من البنك</option>
        </Select>
      )}
    </Field>
  );
}

function CustodianSelect({ receipt }: { receipt: StaffReceiptState }) {
  const isBank = receipt.effectiveChannel === 'bank';
  return (
    <Field label="مستلم المبلغ">
      {(control) => (
        <Select
          {...control}
          disabled={isBank}
          value={isBank ? 'shop' : receipt.holder}
          onChange={(e) => receipt.changeHolder(e.target.value === 'courier' ? 'courier' : 'shop')}
        >
          <option value="shop">المحل</option>
          <option value="courier">المندوب</option>
        </Select>
      )}
    </Field>
  );
}

function ReceiptAmountField({ receipt, amount }: { receipt: StaffReceiptState; amount: number }) {
  return (
    <Field
      label="المبلغ بالشيكل"
      error={
        receipt.amountMismatch ? (
          <>
            المبلغ لا يطابق المطلوب <Money agorot={amount} showDecimals />
          </>
        ) : undefined
      }
    >
      {(control) => (
        <Input {...control} dir="ltr" inputMode="decimal" autoComplete="off" value={receipt.value} onChange={(e) => receipt.changeValue(e.target.value)} />
      )}
    </Field>
  );
}

function ReceiptReferenceField({ receipt }: { receipt: StaffReceiptState }) {
  return (
    <Field label="رقم الإيصال" hint={receipt.needsReference ? undefined : 'اختياري. إذا تركته فارغاً ننشئ رقماً تلقائياً.'}>
      {(control) => (
        <Input {...control} dir="ltr" maxLength={75} autoComplete="off" value={receipt.reference} onChange={(e) => receipt.changeReference(e.target.value)} />
      )}
    </Field>
  );
}

function ReceiptConfirmation({ receipt }: { receipt: StaffReceiptState }) {
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-subhead text-ink">
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-brand"
        checked={receipt.confirmed}
        onChange={(e) => receipt.setConfirmed(e.target.checked)}
      />
      {receipt.effectiveChannel === 'bank' ? 'طابقت العملية والمبلغ مع سجل البنك' : 'عددت النقد وتأكدت من المبلغ'}
    </label>
  );
}

export function StaffReceipt({
  label,
  amount,
  method,
  cashOnly,
  record,
  chooseCustodian,
  defaultCustodian = 'shop',
}: Props) {
  const receipt = useStaffReceipt({ amount, method, cashOnly, chooseCustodian, defaultCustodian, record });
  const { save } = receipt;

  return (
    <form
      className={cardClass('sunken', 'grid w-full min-w-0 gap-3 text-body sm:w-80')}
      onSubmit={(event) => {
        event.preventDefault();
        receipt.submit();
      }}
    >
      <p className="text-subhead font-semibold text-ink">
        {label} · <Money agorot={amount} showDecimals />
      </p>
      {!receipt.isCashOnly && <ChannelSelect receipt={receipt} locked={!!method} />}
      {chooseCustodian && <CustodianSelect receipt={receipt} />}
      <ReceiptAmountField receipt={receipt} amount={amount} />
      <ReceiptReferenceField receipt={receipt} />
      <ReceiptConfirmation receipt={receipt} />
      <Button type="submit" disabled={!receipt.ready || save.isPending || save.isSuccess} fullWidthOnMobile>
        {label}
      </Button>
      {save.isSuccess && save.variables && (
        <NoticeBanner>
          تم تسجيل الإيصال: <bdi dir="ltr">{save.variables.replace(/^(?:cash|bank):/, '')}</bdi>
        </NoticeBanner>
      )}
      <ErrorBanner message={save.error?.message} />
    </form>
  );
}
