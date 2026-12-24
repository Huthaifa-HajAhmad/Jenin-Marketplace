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
      <span><bdi>{delivery.town}، {delivery.landmark}</bdi></span>{' '}
      <a href={`tel:${delivery.phone}`} className="underline"><bdi dir="ltr" className="tabular-nums">{delivery.phone}</bdi></a>
    </p>
  );
}

export function OrderRow({ groupControls, ...actionProps }: OrderActionProps & { groupControls?: ReactNode }) {
  const { order } = actionProps;
  // A finished order is described by its payment; an open one by where the item is.
  const place = isFinished(order)
    ? labelOrFallback(PAYMENT_STATUS_LABELS_AR, order.paymentStatus)
    : labelOrFallback(CUSTODY_STATUS_LABELS_AR, order.custodyStatus);
  return (
    <QueueRow
      details={
        <>
          <p className="flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
            <span><bdi>{order.items.map((item) => item.titleArSnapshot).join('، ')}</bdi> · <Money agorot={order.subtotalAgorot} /></span>
            {order.isDisputed && <Badge tone="danger">متنازع عليه</Badge>}
          </p>
          <p>{labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)} · {place}</p>
          <p>المشتري: <bdi>{order.buyerAlias}</bdi></p>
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
