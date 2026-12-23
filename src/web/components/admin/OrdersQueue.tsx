import { GroupControls } from '@web/components/admin/GroupControls';
import { OrderRow, type AdminOrder } from '@web/components/admin/OrderRow';
import { QueueList, QueueSection } from '@web/components/admin/QueueSection';

/** Group tools are shown once per consolidated parcel, on its first order that already reached the hub. */
function groupToolsOwners(orders: readonly AdminOrder[]): Set<string> {
  const owners = new Set<string>();
  const seenGroups = new Set<string>();
  for (const order of orders) {
    if (order.custodyStatus !== 'at_hub' || seenGroups.has(order.checkoutGroupId)) continue;
    seenGroups.add(order.checkoutGroupId);
    owners.add(order.id);
  }
  return owners;
}

export function OrdersQueue({ orders, staffReceipts }: { orders: readonly AdminOrder[]; staffReceipts: boolean }) {
  const owners = groupToolsOwners(orders);
  return (
    <QueueSection id="queue-orders" title="الطلبات والتسليم" count={orders.length}>
      <QueueList>
        {orders.map((order) => (
          <OrderRow
            key={order.id}
            order={order}
            staffReceipts={staffReceipts}
            groupControls={owners.has(order.id) ? <GroupControls groupId={order.checkoutGroupId} /> : undefined}
          />
        ))}
      </QueueList>
    </QueueSection>
  );
}
