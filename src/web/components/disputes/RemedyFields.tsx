import { DISPUTE_REMEDIES, DISPUTE_REMEDY_LABELS_AR, isRefundRemedy, type DisputeRemedy } from '@domain/disputes/rules';
import { Input } from '@web/components/ui';

/** The <option> list of remedies. A party cannot ask for "dismissed"; only staff can decide it. */
export function RemedyOptions({ includeDismissed = true }: { includeDismissed?: boolean }) {
  const remedies = includeDismissed ? DISPUTE_REMEDIES : DISPUTE_REMEDIES.filter((r) => r !== 'dismissed');
  return (
    <>
      {remedies.map((r) => (
        <option key={r} value={r}>
          {DISPUTE_REMEDY_LABELS_AR[r]}
        </option>
      ))}
    </>
  );
}

/** The shekel amount box, shown only for refund remedies. A partial refund always needs an amount. */
export function RefundAmountInput({
  remedy,
  label,
  optionalPlaceholder,
  value,
  onChange,
}: {
  remedy: DisputeRemedy;
  label: string;
  optionalPlaceholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  if (!isRefundRemedy(remedy)) return null;
  return (
    <Input
      type="text"
      dir="ltr"
      inputMode="decimal"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={remedy === 'partial_refund' ? 'مبلغ الاسترداد الجزئي (مطلوب)' : optionalPlaceholder}
    />
  );
}
