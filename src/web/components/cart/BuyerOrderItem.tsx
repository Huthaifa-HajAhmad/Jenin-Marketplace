import { ReferenceCopy } from '@web/components/ReferenceCopy';
import { ProductLink } from '@web/components/ProductLink';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { canOpenComplaint } from '@domain/disputes/rules';
import { canBuyerCancelOrder, type ClosingGuardInput } from '@domain/orders/closing';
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
  const canCancel = canBuyerCancelOrder(order as ClosingGuardInput).ok;
  const complaintAllowed =
    Boolean(order.isDisputed) ||
    canOpenComplaint(
      {
        status: order.status,
        paymentStatus: order.paymentStatus ?? 'outstanding',
        custodyStatus: order.custodyStatus ?? 'with_seller',
        handedOverAt: order.handedOverAt ?? null,
        returnWindowHours: order.returnWindowHours ?? 24,
      },
      { isStaff: false, earlierComplaintsAt: [], nowIso: new Date().toISOString() },
    ).ok;
  const canReview = order.status === 'completed';
  if (order.status === 'cancelled' || (!canCancel && !whatsapp && !complaintAllowed && !canReview)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {complaintAllowed && (
        <Link to={`/disputes?orderId=${encodeURIComponent(order.id)}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
          {order.isDisputed ? 'متابعة الشكوى' : 'فتح شكوى / إرجاع'}
        </Link>
      )}
      {canReview && (
        <Link to={`/reviews?orderId=${encodeURIComponent(order.id)}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
          تقييم التجربة
        </Link>
      )}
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

function nextStepNote(order: OrderDto): string | null {
  if (order.status === 'pending_seller_confirmation') return 'لا يلزمك إجراء الآن. ننتظر تأكيد البائع.';
  if (order.status === 'confirmed_preparing') {
    return order.fulfillmentMethod === 'direct_courier'
      ? 'أكّد البائع الطلب وبدأ تجهيزه للشحن.'
      : order.custodyStatus === 'at_hub'
        ? 'وصلت هذه القطعة إلى المحل، بانتظار بقية قطع طلبك.'
        : 'أكّد البائع الطلب ويُجهّزه الآن لتسليمه للمحل.';
  }
  if (order.status === 'ready_for_handover') {
    if (order.custodyStatus === 'dispatched_courier') return 'استلم مندوب التوصيل طلبك وهو في طريقه إليك.';
    if (order.fulfillmentMethod === 'shop_pickup') return 'طلبك جاهز للاستلام من محل السوق في جنين.';
    return 'طلبك جاهز وبانتظار استلام مندوب التوصيل.';
  }
  return null;
}

/** One order as the buyer sees it: its progress, its items, and what they can still do. */
export function BuyerOrderItem({ order, highlighted = false, onCancelled }: { order: OrderDto; highlighted?: boolean; onCancelled: () => void }) {
  const step = orderStepIndex(order.status);
  const note = nextStepNote(order);
  const singleItem = order.items.length === 1 ? order.items[0] : null;
  return (
    <li
      id={`buyer-item-${order.id}`}
      className={`space-y-related rounded-tile p-tile-pad ring-1 ring-inset ring-line ${highlighted ? 'bg-info-soft/40' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-related">
        <h3 className="min-w-0 text-subhead font-semibold text-ink">
          {singleItem ? (
            <>
              {singleItem.listingId ? (
                <ProductLink id={singleItem.listingId} title={singleItem.titleArSnapshot} size={singleItem.sizeLabel} />
              ) : (
                <>{singleItem.titleArSnapshot} · المقاس <bdi dir="ltr">{singleItem.sizeLabel}</bdi></>
              )}{' '}
              {singleItem.quantity > 1 && <> × <bdi dir="ltr" className="tabular-nums">{singleItem.quantity}</bdi></>}
            </>
          ) : (
            <>قطع الطلب (<bdi dir="ltr" className="tabular-nums">{order.items.length}</bdi>)</>
          )}
        </h3>
        <Badge tone={order.status === 'cancelled' ? 'danger' : 'brand'}>{labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)}</Badge>
      </div>
      {step !== null && <OrderStepper currentStep={step} />}
      {note && <p className="text-caption font-medium text-brand">{note}</p>}
      <p className="text-caption text-ink-muted">
        قيمة القطع <Money agorot={order.subtotalAgorot} className={(order.quotedDeliveryFeeAgorot ?? 0) > 0 ? '' : 'font-semibold text-ink'} />
        {(order.quotedDeliveryFeeAgorot ?? 0) > 0 && <> · التوصيل <Money agorot={order.quotedDeliveryFeeAgorot ?? 0} /> · المجموع <Money agorot={order.subtotalAgorot + (order.quotedDeliveryFeeAgorot ?? 0)} className="font-semibold text-ink" /></>}
        {' · '}{labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)}
        {' · '}طلب <ReferenceCopy id={order.id} />
      </p>
      {!singleItem && (
        <ul className="list-none space-y-tight p-0 text-caption text-ink">
          {order.items.map((item) => (
            <li key={item.id}>
              {item.listingId ? (
                <ProductLink id={item.listingId} title={item.titleArSnapshot} size={item.sizeLabel} />
              ) : (
                <>{item.titleArSnapshot} · المقاس <bdi dir="ltr">{item.sizeLabel}</bdi></>
              )}{' '}
              × <bdi dir="ltr" className="tabular-nums">{item.quantity}</bdi> · <Money agorot={item.lineTotalAgorot} />
            </li>
          ))}
        </ul>
      )}
      <OrderHelp order={order} onCancelled={onCancelled} />
    </li>
  );
}
