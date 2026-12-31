import { ReferenceCopy } from '@web/components/ReferenceCopy';
import { useRef, type ReactNode } from 'react';
import { OrderActions, type OrderActionProps } from '@web/components/admin/OrderActions';
import { isFinished } from '@web/components/admin/order-steps';
import { QueueRow } from '@web/components/admin/QueueSection';
import { Badge, Money } from '@web/components/ui';
import type { fetchAdminOrders } from '@web/lib/api';
import {
  CUSTODY_STATUS_LABELS_AR,
  FULFILLMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  PAYMENT_STATUS_LABELS_AR,
  formatPalestineDate,
  labelOrFallback,
} from '@web/lib/formatters';

export type AdminOrder = Awaited<ReturnType<typeof fetchAdminOrders>>['items'][number];

function DeliveryLine({ delivery }: { delivery: NonNullable<AdminOrder['delivery']> }) {
  return (
    <p className="font-medium text-ink">
      التوصيل إلى: <span><bdi>{delivery.town}، {delivery.landmark}</bdi></span>{' '}
      <a href={`tel:${delivery.phone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{delivery.phone}</bdi></a>
    </p>
  );
}

/** How long the item waits at the shop for the buyer. A delivery has no such limit. */
function CollectionLine({ expiresAt }: { expiresAt: string }) {
  return expiresAt <= new Date().toISOString()
    ? <p className="font-medium text-danger">انتهت مهلة الاستلام في {formatPalestineDate(expiresAt)}</p>
    : <p>الاستلام حتى {formatPalestineDate(expiresAt)}</p>;
}

function OrderContacts({ order }: { order: AdminOrder }) {
  return (
    <p className="text-ink">
      المشتري: <bdi>{order.buyerAlias}</bdi>
      {order.buyerPhone && (
        <>
          {' · '}
          <a href={`tel:${order.buyerPhone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{order.buyerPhone}</bdi></a>
        </>
      )}
      {order.sellerDisplayName && (
        <span className="block">
          البائع: <bdi>{order.sellerDisplayName}</bdi>
          {order.sellerArea && <> (<bdi>{order.sellerArea}</bdi>)</>}
          {order.sellerPhone && (
            <>
              {' · '}
              <a href={`tel:${order.sellerPhone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{order.sellerPhone}</bdi></a>
            </>
          )}
        </span>
      )}
    </p>
  );
}

export function OrderRow({ groupControls, ...actionProps }: OrderActionProps & { groupControls?: ReactNode }) {
  const { order } = actionProps;
  const title = useRef<HTMLSpanElement>(null);
  const fee = order.quotedDeliveryFeeAgorot ?? 0;
  const collecting = order.paymentStatus === 'outstanding' && order.status !== 'cancelled';
  // A finished order is described by its payment; an open one by where the item is.
  const place = isFinished(order)
    ? labelOrFallback(PAYMENT_STATUS_LABELS_AR, order.paymentStatus)
    : labelOrFallback(CUSTODY_STATUS_LABELS_AR, order.custodyStatus);
  const isWaitingForBuyer = order.fulfillmentMethod === 'shop_pickup' && order.custodyStatus === 'at_hub' && order.collectionExpiresAt !== null;
  return (
    <QueueRow
      details={
        <>
          <p className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
            <span ref={title}><bdi>{order.items.map((item) => item.titleArSnapshot).join('، ')}</bdi></span>
            <Badge tone={isFinished(order) ? 'neutral' : 'info'}>{labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)}</Badge>
            {order.isDisputed && <Badge tone="danger">متنازع عليه</Badge>}
            {order.isParcelIncomplete && <Badge tone="accent">طرد غير مكتمل</Badge>}
          </p>
          <p className="text-subhead font-bold text-ink">
            {collecting ? 'المطلوب تحصيله' : 'قيمة القطع'} <Money agorot={order.subtotalAgorot + (collecting ? fee : 0)} />
          </p>
          {collecting && fee > 0 && <p>القطع <Money agorot={order.subtotalAgorot} /> + رسوم التوصيل <Money agorot={fee} /></p>}
          <p className="font-medium text-brand">{place} · {labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)}</p>
          <OrderContacts order={order} />
          {isWaitingForBuyer && <CollectionLine expiresAt={order.collectionExpiresAt!} />}
          {order.delivery && <DeliveryLine delivery={order.delivery} />}
          <p>
            <ReferenceCopy id={order.id} /> · {formatPalestineDate(order.createdAt)}
          </p>
        </>
      }
      actions={
        <OrderActions
          {...actionProps}
          onRecorded={(label, receiptRef) => {
            actionProps.onRecorded(label, receiptRef);
            if (isFinished(order) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
            const row = title.current?.closest('li');
            row?.animate?.([{ opacity: 1 }, { opacity: 0.3, transform: 'translateY(-4px)' }], { duration: 220, fill: 'forwards' });
          }}
        />
      }
      footer={groupControls}
    />
  );
}
