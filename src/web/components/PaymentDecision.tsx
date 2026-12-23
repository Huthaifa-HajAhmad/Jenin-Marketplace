import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Button, Field, Input, Select } from '@web/components/ui';
import { usePaymentDecision, type Outcome } from '@web/components/use-payment-decision';

function toOutcome(value: string): Outcome {
  return value === 'paid' || value === 'unpaid' ? value : 'unknown';
}

function OutcomeSelect({ outcome, onChange }: { outcome: Outcome; onChange: (outcome: Outcome) => void }) {
  return (
    <Field label="نتيجة التحقق" className="sm:col-span-2">
      {(control) => (
        <Select {...control} value={outcome} onChange={(e) => onChange(toOutcome(e.target.value))}>
          <option value="unknown">غير محسومة — إبقاء التعليق</option>
          <option value="paid">تأكد الدفع — تسجيله دون دفع جديد</option>
          <option value="unpaid">تأكد عدم الدفع — السماح بمحاولة جديدة</option>
        </Select>
      )}
    </Field>
  );
}

function PaidFields({ amountError }: { amountError: string | null }) {
  return (
    <>
      <Field label="رقم الإيصال">
        {(control) => <Input {...control} name="receipt" dir="ltr" required maxLength={80} />}
      </Field>
      <Field label="المبلغ بالشيكل" error={amountError}>
        {(control) => <Input {...control} name="amount" dir="ltr" inputMode="decimal" required />}
      </Field>
    </>
  );
}

export function PaymentDecision({ id }: { id: string }) {
  const { outcome, setOutcome, amountError, decision, submit, resetFeedback } = usePaymentDecision(id);

  return (
    <form
      onSubmit={submit}
      onChange={resetFeedback}
      className="space-y-3"
    >
      <fieldset disabled={decision.isPending} className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
        <OutcomeSelect outcome={outcome} onChange={setOutcome} />
        <Field label="مرجع الدليل">
          {(control) => <Input {...control} name="evidence" required minLength={3} maxLength={160} />}
        </Field>
        <Field label="سبب القرار">
          {(control) => <Input {...control} name="reason" required minLength={3} maxLength={400} />}
        </Field>
        {outcome === 'paid' && <PaidFields amountError={amountError} />}
        {outcome !== 'unknown' && (
          <label key={outcome} className="flex min-h-11 items-center gap-2.5 text-subhead text-ink sm:col-span-2">
            <input type="checkbox" required className="size-5 shrink-0 accent-ink" />
            تحققت من الدليل وأؤكد القرار النهائي
          </label>
        )}
        <Button type="submit" fullWidthOnMobile className="sm:col-span-2">
          تسجيل نتيجة التحقق
        </Button>
      </fieldset>
      <ErrorBanner message={decision.error?.message} />
      {decision.isSuccess && outcome === 'unknown' && <NoticeBanner>تم حفظ الملاحظة وبقيت العملية معلّقة.</NoticeBanner>}
    </form>
  );
}
