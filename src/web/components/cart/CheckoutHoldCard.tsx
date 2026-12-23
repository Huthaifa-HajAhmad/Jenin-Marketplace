import { useMutation } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Button, Card } from '@web/components/ui';
import { submitCheckout } from '@web/lib/api';
import { formatDeadlineCountdown } from '@web/lib/formatters';
import type { PilotPaymentsMode } from '@web/lib/api';

type Submitted = Awaited<ReturnType<typeof submitCheckout>>;

const PAYMENT_NOTES: Record<PilotPaymentsMode, string> = {
  cash_only: 'الدفع نقداً عند الاستلام، وتأكيد الطلب لا يعني الدفع.',
  rehearsal: 'تجربة خاصة بدون دفع فعلي، وتأكيد الطلب لا يعني الدفع.',
  cash_and_bank: 'يؤكّد الموظف الدفع عند التسليم، وتأكيد الطلب لا يعني الدفع.',
};

/** The running payment hold: a countdown and one button that sends one order per seller. */
export function CheckoutHoldCard({
  sessionId,
  expiresAt,
  nowMs,
  paymentNote,
  focusSubmit,
  onSubmitted,
}: {
  sessionId: string;
  expiresAt: string;
  nowMs: number;
  paymentNote: PilotPaymentsMode | null;
  focusSubmit: boolean;
  onSubmitted: (result: Submitted) => void;
}) {
  const submit = useMutation({ mutationFn: () => submitCheckout(sessionId), onSuccess: onSubmitted });

  return (
    <Card tier="raised" aria-labelledby="hold-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="hold-title" className="m-0 flex items-center gap-2 text-heading font-semibold text-accent">
          <Clock className="size-5" aria-hidden="true" />
          حجز الدفع النشط
        </h2>
        <span className="rounded-full bg-accent-soft px-3 py-1 text-subhead font-semibold text-accent">
          <bdi dir="ltr" className="tabular-nums">{formatDeadlineCountdown(expiresAt, nowMs)}</bdi>
        </span>
      </div>
      {paymentNote && <p className="m-0 text-caption text-ink-muted">{PAYMENT_NOTES[paymentNote]}</p>}
      <ErrorBanner message={submit.error?.message} />
      <Button autoFocus={focusSubmit} disabled={submit.isPending} onClick={() => submit.mutate()} fullWidthOnMobile>
        {submit.isPending ? 'جاري الإرسال...' : 'تأكيد وإرسال الطلبات'}
      </Button>
    </Card>
  );
}
