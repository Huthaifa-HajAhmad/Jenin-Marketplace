import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { canBuyerCancelOrder, type TransitionGuardInput } from '@domain/orders/state-machine';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Button, Money, OrderStepper, buttonClass, orderStepIndex } from '@web/components/ui';
import { cancelBuyerOrder, type OrderDto } from '@web/lib/api';
import { FULFILLMENT_LABELS_AR, ORDER_STATUS_LABELS_AR, labelOrFallback, shortReference } from '@web/lib/formatters';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';
import { useShop, whatsappLink } from '@web/lib/shop-api';

/** Cancelling cannot be undone, so the first press only asks. */
function CancelOrder({ orderId, onCancelled }: { orderId: string; onCancelled: () => void }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelBuyerOrder(orderId),
    onSuccess: () => {
      onCancelled();
      return invalidateAfterOrderMutation(qc);
    },
  });
  if (!asking) {
    return <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>إلغاء الطلب</Button>;
  }
  return (
    <div role="group" aria-label="تأكيد إلغاء الطلب" className="flex w-full flex-wrap gap-2">
      <Button variant="danger" size="sm" disabled={cancel.isPending} onClick={() => cancel.mutate()}>نعم، ألغِ الطلب</Button>
      <Button autoFocus variant="secondary" size="sm" disabled={cancel.isPending} onClick={() => setAsking(false)}>إبقاء الطلب</Button>
      <ErrorBanner className="w-full" message={cancel.error?.message} />
    </div>
  );
}

function OrderHelp({ order, onCancelled }: { order: OrderDto; onCancelled: () => void }) {
  const { whatsapp } = useShop().contact;
  const canCancel = canBuyerCancelOrder(order as TransitionGuardInput).ok;
  if (order.status === 'cancelled' || (!canCancel && !whatsapp)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {whatsapp && (
        <a
          href={whatsappLink(whatsapp, `مرحباً، عندي سؤال عن الطلب ${shortReference(order.id)}`)}
          target="_blank"
          rel="noreferrer"
          className={buttonClass({ variant: 'tonal', size: 'sm' })}
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          اسأل المحل عن هذا الطلب
        </a>
      )}
      {canCancel && <CancelOrder orderId={order.id} onCancelled={onCancelled} />}
    </div>
  );
}

/** One order as the buyer sees it: its progress, its items, and what they can still do. */
export function BuyerOrderItem({ order, onCancelled }: { order: OrderDto; onCancelled: () => void }) {
  const step = orderStepIndex(order.status);
  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 text-subhead font-semibold text-ink">{order.items.map((item) => item.titleArSnapshot).join('، ')}</h3>
        <Badge tone={order.status === 'cancelled' ? 'danger' : 'brand'}>{labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)}</Badge>
      </div>
      {step !== null && <OrderStepper currentStep={step} />}
      <p className="text-caption text-ink-muted">
        المجموع <Money agorot={order.subtotalAgorot} />
        {(order.quotedDeliveryFeeAgorot ?? 0) > 0 && <> · التوصيل <Money agorot={order.quotedDeliveryFeeAgorot ?? 0} /></>}
        {' · '}{labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)}
        {' · '}طلب <bdi dir="ltr">{shortReference(order.id)}</bdi>
      </p>
      <ul className="list-disc space-y-0.5 ps-5 text-caption text-ink">
        {order.items.map((item) => (
          <li key={item.id}>
            {item.titleArSnapshot} (<bdi dir="ltr">{item.sizeLabel} × {item.quantity}</bdi>) — <Money agorot={item.lineTotalAgorot} />
          </li>
        ))}
      </ul>
      <OrderHelp order={order} onCancelled={onCancelled} />
    </li>
  );
}
