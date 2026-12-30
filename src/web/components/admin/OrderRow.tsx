import type { ReactNode } from 'react';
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
  shortReference,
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

export function OrderRow({ groupControls, ...actionProps }: OrderActionProps & { groupControls?: ReactNode }) {
  const { order } = actionProps;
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
            <span><bdi>{order.items.map((item) => item.titleArSnapshot).join('، ')}</bdi> · <Money agorot={order.subtotalAgorot} /></span>
            {order.isDisputed && <Badge tone="danger">متنازع عليه</Badge>}
            {order.isParcelIncomplete && <Badge tone="accent">طرد غير مكتمل</Badge>}
          </p>
          <p>{labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)} · {place}</p>
          <p>
            المشتري: <bdi>{order.buyerAlias}</bdi>
            {order.buyerPhone && (
              <>
                {' · '}
                <a href={`tel:${order.buyerPhone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{order.buyerPhone}</bdi></a>
              </>
            )}
            {order.sellerDisplayName && (
              <>
                {' · البائع: '}<bdi>{order.sellerDisplayName}</bdi>
                {order.sellerArea && <> (<bdi>{order.sellerArea}</bdi>)</>}
                {order.sellerPhone && (
                  <>
                    {' · '}
                    <a href={`tel:${order.sellerPhone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{order.sellerPhone}</bdi></a>
                  </>
                )}
              </>
            )}
          </p>
          {isWaitingForBuyer && <CollectionLine expiresAt={order.collectionExpiresAt!} />}
          {order.delivery && <DeliveryLine delivery={order.delivery} />}
          <p>
            <bdi dir="ltr">{shortReference(order.id)}</bdi> · {formatPalestineDate(order.createdAt)} · {labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)}
          </p>
        </>
      }
      actions={<OrderActions {...actionProps} />}
      footer={groupControls}
    />
  );
}
