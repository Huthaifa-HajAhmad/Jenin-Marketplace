import { useQueries } from '@tanstack/react-query';
import { ConsolidationChoices } from '@web/components/cart/ConsolidationChoices';
import { Badge, Card, Money, OrderStepper, orderStepIndex } from '@web/components/ui';
import { fetchConsolidationGroup, type ConsolidationGroupDto, type OrderDto } from '@web/lib/api';
import {
  CONSOLIDATION_STATUS_LABELS_AR,
  FULFILLMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  formatPalestineDateTime,
  labelOrFallback,
  shortReference,
} from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

function OrderItem({ order }: { order: OrderDto }) {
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
    </li>
  );
}

function GroupStatus({ group, parcelFeeAgorot, onChosen }: { group: ConsolidationGroupDto; parcelFeeAgorot: number; onChosen: () => void }) {
  return (
    <div className="space-y-2 rounded-tile bg-sunken p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-caption font-semibold text-ink">
          تجميع الطلبات <bdi dir="ltr" className="tabular-nums">{shortReference(group.checkoutGroupId)}</bdi>
        </span>
        <Badge tone={group.status === 'delayed_buyer_choice' ? 'accent' : 'info'}>
          {labelOrFallback(CONSOLIDATION_STATUS_LABELS_AR, group.status)}
        </Badge>
      </div>
      {group.consolidationExpiresAt && (
        <p className="text-caption text-ink-muted">مهلة التجميع: {formatPalestineDateTime(group.consolidationExpiresAt)}</p>
      )}
      {group.collectionExpiresAt && (
        <p className="text-caption text-ink-muted">مهلة الاستلام: {formatPalestineDateTime(group.collectionExpiresAt)}</p>
      )}
      {group.status === 'delayed_buyer_choice' && (
        <ConsolidationChoices groupId={group.checkoutGroupId} parcelFeeAgorot={parcelFeeAgorot} onDone={onChosen} />
      )}
    </div>
  );
}

/** Sent orders, grouped by the checkout they came from. Each group shows its collection status above its orders. */
export function OrdersCard({
  orders,
  userId,
  defaultParcelFeeAgorot,
  onChoiceSaved,
}: {
  orders: readonly OrderDto[];
  userId: string | null;
  defaultParcelFeeAgorot: number;
  onChoiceSaved: () => void;
}) {
  const groupIds = [...new Set(orders.map((order) => order.checkoutGroupId))];
  const groupQueries = useQueries({
    queries: groupIds.map((groupId) => ({
      queryKey: queryKeys.consolidationGroup(userId, groupId),
      queryFn: () => fetchConsolidationGroup(groupId),
    })),
  });

  return (
    <Card aria-labelledby="orders-title" className="space-y-4">
      <h2 id="orders-title" className="text-heading font-semibold text-ink">
        طلباتي <span className="text-subhead font-medium text-ink-muted">(<bdi dir="ltr" className="tabular-nums">{orders.length}</bdi>)</span>
      </h2>
      {groupIds.map((groupId, index) => {
        const payload = groupQueries[index]?.data;
        return (
          <div key={groupId} className="space-y-3">
            {payload?.group && (
              <GroupStatus
                group={payload.group}
                parcelFeeAgorot={payload.defaultParcelDeliveryFeeAgorot ?? defaultParcelFeeAgorot}
                onChosen={onChoiceSaved}
              />
            )}
            <ul className="list-none divide-y divide-line p-0">
              {orders
                .filter((order) => order.checkoutGroupId === groupId)
                .map((order) => <OrderItem key={order.id} order={order} />)}
            </ul>
          </div>
        );
      })}
    </Card>
  );
}
