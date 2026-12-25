import { useState } from 'react';
import { NoticeBanner } from '@web/components/admin/Banners';
import { GroupControls } from '@web/components/admin/GroupControls';
import { OrderRow, type AdminOrder } from '@web/components/admin/OrderRow';
import type { OrderPages } from '@web/components/admin/use-admin-orders';
import { Button, Disclosure } from '@web/components/ui';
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

/** Orders that need staff first; finished ones stay folded below, where a refund can still start. */
export function OrdersQueue({ open, finished, staffReceipts }: { open: OrderPages; finished: OrderPages; staffReceipts: boolean }) {
  const [recorded, setRecorded] = useState<{ label: string; receiptRef: string }>();
  const owners = groupToolsOwners(open.orders);
  const rows = ({ orders, loadMore, isLoadingMore }: OrderPages) => (
    <>
      <QueueList>
        {orders.map((order) => (
          <OrderRow
            key={order.id}
            order={order}
            staffReceipts={staffReceipts}
            onRecorded={(label, receiptRef) => setRecorded({ label, receiptRef })}
            groupControls={owners.has(order.id) ? <GroupControls groupId={order.checkoutGroupId} /> : undefined}
          />
        ))}
      </QueueList>
      {loadMore && (
        <Button variant="secondary" size="sm" disabled={isLoadingMore} onClick={loadMore} fullWidthOnMobile>عرض طلبات أقدم</Button>
      )}
    </>
  );
  return (
    <QueueSection id="queue-orders" title="الطلبات والتسليم" count={open.total}>
      {recorded && (
        <NoticeBanner>
          تم تسجيل {recorded.label}. رقم الإيصال: <bdi dir="ltr">{recorded.receiptRef.replace(/^(?:cash|bank):/, '')}</bdi>
        </NoticeBanner>
      )}
      {open.total > 0 ? rows(open) : <p className="text-caption text-ink-muted">لا توجد طلبات تنتظر إجراءً.</p>}
      {finished.total > 0 && (
        <Disclosure label={<>طلبات منتهية (<bdi dir="ltr" className="tabular-nums">{finished.total}</bdi>)</>}>{rows(finished)}</Disclosure>
      )}
    </QueueSection>
  );
}
