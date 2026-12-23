import { DISPUTE_REMEDY_LABELS_AR, type DisputeRemedy } from '@domain/disputes/rules';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { refundDueAgorot } from '@web/components/disputes/dispute-refund';
import type { CashRefund } from '@web/components/disputes/use-cash-refund';
import { Button, Field, Input, Money } from '@web/components/ui';
import type { DisputeCaseDto } from '@web/lib/disputes-api';

type Props = { dispute: DisputeCaseDto; refund: CashRefund; staffReceipts: boolean };

/** The older confirmation form, used when the staff receipt flow is switched off. */
function CashConfirmationForm({ refund }: { refund: CashRefund }) {
  return (
    <div className="space-y-3">
      <Field label="تأكيد المبلغ النقدي المصروف بالشيكل">
        {(control) => (
          <Input
            {...control}
            type="text"
            dir="ltr"
            inputMode="decimal"
            value={refund.cashRefundConfirmShekels}
            onChange={(e) => refund.setCashRefundConfirmShekels(e.target.value)}
            placeholder="45.5"
          />
        )}
      </Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-caption text-ink">
        <input
          type="checkbox"
          checked={refund.cashRefundConfirmed}
          onChange={(e) => refund.setCashRefundConfirmed(e.target.checked)}
          className="size-5 shrink-0"
        />
        <span>أؤكد تسليم المبلغ النقدي للمشتري ومطابقته لقرار النزاع</span>
      </label>
      <Button
        type="button"
        variant="danger"
        disabled={refund.mutation.isPending}
        onClick={refund.submit}
        fullWidthOnMobile
      >
        {refund.mutation.isPending ? 'جارٍ تنفيذ الاسترداد...' : 'تنفيذ الاسترداد النقدي وفق القرار'}
      </Button>
    </div>
  );
}

function RefundAction({ dispute, refund, staffReceipts }: Props) {
  const amount = refundDueAgorot(dispute);
  if (dispute.status === 'appealed') {
    return (
      <p className="m-0 text-caption font-medium text-accent">
        تنفيذ الاسترداد متوقف مؤقتاً لحين البت النهائي في الاستئناف المفتوح.
      </p>
    );
  }
  if (!staffReceipts) return <CashConfirmationForm refund={refund} />;
  return (
    <StaffReceipt
      key={dispute.id}
      amount={amount}
      label="تسجيل استرداد النزاع"
      record={(receiptRef) => refund.mutation.mutateAsync({ dispute, confirmedAgorot: amount, receiptRef })}
    />
  );
}

/** Staff pay out a decided refund that is still waiting for cash to change hands. */
export function StaffCashRefundPanel({ remedy, ...props }: Props & { remedy: DisputeRemedy }) {
  return (
    <div className="space-y-3 rounded-tile bg-accent-soft p-4">
      <div className="text-subhead font-bold text-accent">تنفيذ الاسترداد المعلّق ({DISPUTE_REMEDY_LABELS_AR[remedy]})</div>
      <div className="text-body text-ink">
        المبلغ المقرَّر صرفه للمشتري:{' '}
        <strong>
          <Money agorot={refundDueAgorot(props.dispute)} showDecimals />
        </strong>
      </div>
      <RefundAction {...props} />
    </div>
  );
}
