import { useState } from 'react';
import { NoticeBanner } from '@web/components/admin/Banners';
import { GroupControls } from '@web/components/admin/GroupControls';
import { OrderRow, type AdminOrder } from '@web/components/admin/OrderRow';
import type { OrderPages } from '@web/components/admin/use-admin-orders';
import { Button, Disclosure, Input, Segmented } from '@web/components/ui';
import { QueueList, QueueSection } from '@web/components/admin/QueueSection';
import { ORDER_STATUS_LABELS_AR } from '@web/lib/formatters';

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'كل الحالات' },
  { value: 'pending_seller_confirmation', label: ORDER_STATUS_LABELS_AR.pending_seller_confirmation! },
  { value: 'confirmed_preparing', label: ORDER_STATUS_LABELS_AR.confirmed_preparing! },
  { value: 'ready_for_handover', label: ORDER_STATUS_LABELS_AR.ready_for_handover! },
] as const;

/** Group tools are shown once per consolidated parcel with an active collection window. */
function groupToolsOwners(orders: readonly AdminOrder[]): Set<string> {
  const owners = new Set<string>();
  const seenGroups = new Set<string>();
  for (const order of orders) {
    if (order.custodyStatus !== 'at_hub' || !order.collectionExpiresAt || seenGroups.has(order.checkoutGroupId)) continue;
    seenGroups.add(order.checkoutGroupId);
    owners.add(order.id);
  }
  return owners;
}

/** Orders that need staff first; finished ones stay folded below, where a refund can still start. */
export function OrdersQueue({ open, finished, staffReceipts }: { open: OrderPages; finished: OrderPages; staffReceipts: boolean }) {
  const [recorded, setRecorded] = useState<{ label: string; receiptRef: string }>();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const owners = groupToolsOwners(open.orders);
  const needle = query.trim().toLowerCase();
  const matchesFilter = (order: AdminOrder) => {
    if (statusFilter !== 'all' && order.status !== statusFilter) return false;
    if (!needle) return true;
    const text = [
      order.id, order.buyerAlias, order.sellerDisplayName ?? '', order.buyerPhone ?? '',
      ...order.items.map((it) => it.titleArSnapshot),
    ].join(' ').toLowerCase();
    return text.includes(needle);
  };
  const filteredOpen: OrderPages = { ...open, orders: open.orders.filter(matchesFilter) };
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
      {open.total > 1 && (
        <div className="space-y-2">
          <Input
            type="search"
            aria-label="بحث في الطلبات"
            placeholder="بحث برقم الطلب أو المشتري أو البائع..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Segmented
            appearance="chips"
            label="تصفية حالة الطلب"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_FILTER_OPTIONS}
          />
        </div>
      )}
      {recorded && (
        <NoticeBanner>
          تم تسجيل {recorded.label}. رقم الإيصال: <bdi dir="ltr">{recorded.receiptRef.replace(/^(?:cash|bank):/, '')}</bdi>
        </NoticeBanner>
      )}
      {open.total > 0 ? (filteredOpen.orders.length > 0 ? rows(filteredOpen) : <p className="text-caption text-ink-muted">لا توجد طلبات مطابقة للبحث.</p>) : <p className="text-caption text-ink-muted">لا توجد طلبات تنتظر إجراءً.</p>}
      {finished.total > 0 && (
        <Disclosure label={<>طلبات منتهية (<bdi dir="ltr" className="tabular-nums">{finished.total}</bdi>)</>}>{rows(finished)}</Disclosure>
      )}
    </QueueSection>
  );
}
