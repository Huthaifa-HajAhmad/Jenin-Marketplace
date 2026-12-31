import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ConsolidationChoices } from '@web/components/cart/ConsolidationChoices';
import { BuyerOrderItem } from '@web/components/cart/BuyerOrderItem';
import { ShopInfo } from '@web/components/shop/ShopInfo';
import { Badge, Button, Disclosure } from '@web/components/ui';
import { fetchConsolidationGroup, type ConsolidationGroupDto, type OrderDto } from '@web/lib/api';
import {
  CONSOLIDATION_STATUS_LABELS_AR,
  formatPalestineDateTime,
  labelOrFallback,
  shortReference,
} from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';
import { useShop } from '@web/lib/shop-api';

/** Shown once above the orders, because every pickup is collected from the same place. */
function PickupPlace() {
  const { shop } = useShop();
  if (!shop) return null;
  return (
    <div className="space-y-2 rounded-tile bg-sunken p-3">
      <h3 className="text-subhead font-semibold text-ink">الاستلام من <bdi>{shop.name}</bdi></h3>
      <ShopInfo shop={shop} />
    </div>
  );
}

const awaitsPickup = (order: OrderDto) =>
  order.fulfillmentMethod === 'shop_pickup' && order.status !== 'completed' && order.status !== 'cancelled';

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
        <ConsolidationChoices
          groupId={group.checkoutGroupId}
          parcelFeeAgorot={parcelFeeAgorot}
          canShip={group.fulfillmentMethod !== 'shop_pickup'}
          onDone={onChosen}
        />
      )}
    </div>
  );
}

/** Sent orders, grouped by the checkout they came from. Each group shows its collection status above its orders. */
export function OrdersCard({
  orders,
  userId,
  defaultParcelFeeAgorot,
  highlightOrderId,
  highlightGroupId,
  onChoiceSaved,
  onCancelled,
}: {
  orders: readonly OrderDto[];
  userId: string | null;
  defaultParcelFeeAgorot: number;
  highlightOrderId?: string | null;
  highlightGroupId?: string | null;
  onChoiceSaved: () => void;
  onCancelled: () => void;
}) {
  const [activeLimit, setActiveLimit] = useState(6);
  const [finishedLimit, setFinishedLimit] = useState(6);
  const groupIds = [...new Set(orders.map((order) => order.checkoutGroupId))];
  const isAllFinished = (groupId: string) =>
    orders.filter((order) => order.checkoutGroupId === groupId).every((o) => o.status === 'completed' || o.status === 'cancelled');
  const isAllCancelled = (groupId: string) =>
    orders.every((order) => order.checkoutGroupId !== groupId || order.status === 'cancelled');
  const activeGroups = groupIds.filter((g) => !isAllFinished(g));
  const finishedGroups = groupIds.filter((g) => isAllFinished(g));
  const highlightedGroupId = highlightGroupId
    ?? (highlightOrderId ? orders.find((o) => o.id === highlightOrderId)?.checkoutGroupId ?? null : null);
  const pickVisible = (groups: readonly string[], limit: number) => {
    const head = groups.slice(0, limit);
    return highlightedGroupId && groups.includes(highlightedGroupId) && !head.includes(highlightedGroupId)
      ? [...head, highlightedGroupId]
      : head;
  };
  const shownActive = pickVisible(activeGroups, activeLimit);
  const shownFinished = pickVisible(finishedGroups, finishedLimit);
  const groupQueries = useQueries({
    queries: groupIds.map((groupId) => ({
      enabled: !isAllCancelled(groupId) && (shownActive.includes(groupId) || shownFinished.includes(groupId)),
      queryKey: queryKeys.consolidationGroup(userId, groupId),
      queryFn: () => fetchConsolidationGroup(groupId),
    })),
  });
  const openFinished = Boolean(highlightedGroupId && finishedGroups.includes(highlightedGroupId));
  const renderGroup = (groupId: string) => {
    const index = groupIds.indexOf(groupId);
    const payload = groupQueries[index]?.data;
    const groupOrders = orders.filter((order) => order.checkoutGroupId === groupId);
    return (
      <div
        key={groupId}
        id={`buyer-group-${groupId}`}
        className={`space-y-group [&+div[id]]:border-t [&+div[id]]:border-line [&+div[id]]:pt-group ${highlightGroupId === groupId ? 'rounded-tile ring-2 ring-brand p-inset-pad' : ''}`}
      >
        {payload?.group && !isAllCancelled(groupId) && (
          <GroupStatus
            group={payload.group}
            parcelFeeAgorot={payload.defaultParcelDeliveryFeeAgorot ?? defaultParcelFeeAgorot}
            onChosen={onChoiceSaved}
          />
        )}
        <ul className="list-none divide-y divide-line p-0">
          {groupOrders.map((order) => (
            <BuyerOrderItem key={order.id} order={order} highlighted={highlightOrderId === order.id} onCancelled={onCancelled} />
          ))}
        </ul>
      </div>
    );
  };

  return (
    <section aria-labelledby="orders-title" className="space-y-group">
      <h2 id="orders-title" className="text-heading font-semibold text-ink in-[details]:hidden">
        {activeGroups.length ? 'سجل الطلبات' : 'الطلبات السابقة'} <span className="text-subhead font-medium text-ink-muted">(<bdi dir="ltr" className="tabular-nums">{orders.length}</bdi>)</span>
      </h2>
      {orders.some(awaitsPickup) && <PickupPlace />}
      {activeGroups.length > 0 ? (
        <>
          {shownActive.map(renderGroup)}
          {activeGroups.length > shownActive.length && (
            <Button variant="secondary" size="sm" onClick={() => setActiveLimit((n) => n + 6)} fullWidthOnMobile>
              عرض المزيد
            </Button>
          )}
          {finishedGroups.length > 0 && (
            <Disclosure label={<>الطلبات السابقة (<bdi dir="ltr" className="tabular-nums">{finishedGroups.length}</bdi>)</>} defaultOpen={openFinished}>
              <div className="space-y-3">
                {shownFinished.map(renderGroup)}
                {finishedGroups.length > shownFinished.length && (
                  <Button variant="secondary" size="sm" onClick={() => setFinishedLimit((n) => n + 6)} fullWidthOnMobile>
                    عرض المزيد
                  </Button>
                )}
              </div>
            </Disclosure>
          )}
        </>
      ) : (
        <>
          {shownFinished.map(renderGroup)}
          {finishedGroups.length > shownFinished.length && (
            <Button variant="secondary" size="sm" onClick={() => setFinishedLimit((n) => n + 6)} fullWidthOnMobile>
              عرض المزيد
            </Button>
          )}
        </>
      )}
    </section>
  );
}
