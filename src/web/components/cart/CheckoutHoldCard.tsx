import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import type { DeliveryDetailsInput } from '@shared/contracts/shop';
import { ErrorBanner } from '@web/components/admin/Banners';
import { DeliveryFields } from '@web/components/cart/DeliveryFields';
import { deliveryErrors } from '@web/components/cart/delivery-form';
import { focusFirstInvalid } from '@web/components/listings/create/draft-errors';
import { Button, Card } from '@web/components/ui';
import { cancelCheckout, submitCheckout } from '@web/lib/api';
import { formatDeadlineCountdown } from '@web/lib/formatters';
import type { PilotPaymentsMode } from '@web/lib/api';
import { ApiError } from '@web/lib/http';

type Submitted = Awaited<ReturnType<typeof submitCheckout>>;

const PAYMENT_NOTES: Record<PilotPaymentsMode, string> = {
  cash_only: 'الدفع نقداً عند الاستلام، وتأكيد الطلب لا يعني الدفع.',
  rehearsal: 'تجربة خاصة بدون دفع فعلي، وتأكيد الطلب لا يعني الدفع.',
  cash_and_bank: 'يؤكّد الموظف الدفع عند التسليم، وتأكيد الطلب لا يعني الدفع.',
};

/** The address form and the button that sends the orders. */
function useHoldSubmit(sessionId: string, method: string | undefined, defaultTown: string, requirePhone: boolean, onSubmitted: (result: Submitted) => void) {
  const [delivery, setDelivery] = useState<DeliveryDetailsInput>({ town: defaultTown, landmark: '', phone: '' });
  const [attempted, setAttempted] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  // A hold from an old link does not say how it is delivered; then the server's answer opens the form.
  const [isDelivery, setIsDelivery] = useState(method !== undefined && method !== 'shop_pickup');
  const submit = useMutation({
    mutationFn: () => submitCheckout(sessionId, isDelivery ? delivery : undefined),
    onSuccess: onSubmitted,
    onError: (error) => {
      if (error instanceof ApiError && (error.code === 'DELIVERY_DETAILS_REQUIRED' || error.code === 'DELIVERY_PHONE_REQUIRED')) {
        setIsDelivery(true);
      }
    },
  });
  const errors = deliveryErrors(delivery, requirePhone);

  function send() {
    if (isDelivery) setAttempted(true);
    if (isDelivery && Object.keys(errors).length > 0) window.setTimeout(() => formRef.current && focusFirstInvalid(formRef.current));
    else submit.mutate();
  }
  return { delivery, setDelivery, formRef, submit, isDelivery, errors: attempted ? errors : {}, send };
}

/** The running payment hold: a countdown and one button that sends one order per seller. */
export function CheckoutHoldCard({
  sessionId,
  expiresAt,
  nowMs,
  paymentNote,
  focusSubmit,
  fulfillmentMethod,
  defaultTown,
  requirePhone = false,
  onSubmitted,
  onCancelled,
  onAlreadySubmitted,
}: {
  sessionId: string;
  expiresAt: string;
  nowMs: number;
  paymentNote: PilotPaymentsMode | null;
  focusSubmit: boolean;
  fulfillmentMethod: string | undefined;
  /** The buyer's own town, the usual place to deliver to. */
  defaultTown: string;
  /** Required when the buyer signed up with Google and has no phone number on file. */
  requirePhone?: boolean;
  onSubmitted: (result: Submitted) => void;
  onCancelled?: (result: { status: string; restoredInspectionIds: string[] }) => void;
  onAlreadySubmitted?: () => void;
}) {
  const { delivery, setDelivery, formRef, submit, isDelivery, errors, send } = useHoldSubmit(sessionId, fulfillmentMethod, defaultTown, requirePhone, onSubmitted);
  const cancel = useMutation({
    mutationFn: () => cancelCheckout(sessionId),
    onSuccess: (res) => onCancelled?.(res),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        onAlreadySubmitted?.();
      }
    },
  });

  return (
    <Card tier="raised" aria-labelledby="hold-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="hold-title" className="flex items-center gap-2 text-heading font-semibold text-accent">
          <Clock className="size-5" aria-hidden="true" />
          القطع محجوزة لإتمام الطلب
        </h2>
        <span className="rounded-full bg-accent-soft px-3 py-1 text-subhead font-semibold text-accent">
          <bdi dir="ltr" className="tabular-nums">{formatDeadlineCountdown(expiresAt, nowMs)}</bdi>
        </span>
      </div>
      {paymentNote && <p className="text-caption text-ink-muted">{PAYMENT_NOTES[paymentNote]}</p>}
      {isDelivery && (
        <div ref={formRef}>
          {/* Without a known method, the form opens after the button is pressed, so the buyer is taken to it. */}
          <DeliveryFields value={delivery} errors={errors} focusLandmark={focusSubmit || !fulfillmentMethod} requirePhone={requirePhone} onChange={setDelivery} />
        </div>
      )}
      <ErrorBanner message={submit.error?.message ?? cancel.error?.message} />
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <Button autoFocus={focusSubmit && !isDelivery} disabled={submit.isPending || cancel.isPending} onClick={send} fullWidthOnMobile>
          {submit.isPending ? 'جاري الإرسال...' : 'تأكيد وإرسال الطلبات'}
        </Button>
        {onCancelled && (
          <Button variant="secondary" disabled={submit.isPending || cancel.isPending} onClick={() => cancel.mutate()} fullWidthOnMobile>
            {cancel.isPending ? 'جارٍ الإلغاء…' : 'تعديل طريقة الاستلام / إلغاء الحجز'}
          </Button>
        )}
      </div>
    </Card>
  );
}
