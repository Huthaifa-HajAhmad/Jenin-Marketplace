import type { ModerationStatus } from '@web/components/admin/ListingsQueue';
import type { QueueChip } from '@web/components/admin/QueueSummary';
import type { AdminQueues } from '@web/components/admin/use-admin-queues';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

/** Queues that are hidden when empty and listed together in one "nothing here" row instead. */
export function collapsibleQueues(q: AdminQueues) {
  return [
    { id: 'queue-merchants', label: 'طلبات المحلات', count: q.merchantItems.length, total: q.merchantItems.length },
    { id: 'queue-reports', label: 'البلاغات', count: q.reportItems.filter((r) => r.status === 'open').length, total: q.reportItems.length },
    { id: 'queue-inspections', label: 'طلبات الفحص', count: q.inspectionItems.length, total: q.inspectionItems.length },
    { id: 'queue-orders', label: 'الطلبات', count: q.openOrders.total, total: q.openOrders.total + q.finishedOrders.total },
    { id: 'queue-courier-cash', label: 'نقود مع التوصيل', count: q.courierCashItems.length, total: q.courierCashItems.length },
  ];
}

/**
 * The counters at the top of the page. The listings counter uses the loaded list
 * when it shows pending listings, and the server's count for any other filter.
 */
export function queueChips({ queues, counts, listingStatus, waitingPhones, visible }: {
  queues: AdminQueues;
  counts: NavCountsDto['adminQueues'] | undefined;
  listingStatus: ModerationStatus;
  /** Left out when this server does not confirm numbers by hand. */
  waitingPhones: number | undefined;
  visible: ReadonlyArray<{ id: string; label: string; count: number }>;
}): QueueChip[] {
  return [
    ...(waitingPhones === undefined ? [] : [{ id: 'queue-phones', label: 'أرقام بانتظار التأكيد', count: waitingPhones }]),
    { id: 'queue-listings', label: 'الإعلانات', count: listingStatus === 'pending_review' ? queues.listingItems.length : (counts?.pendingListings ?? 0) },
    ...visible.map(({ id, label, count }) => ({ id, label, count })),
    { id: 'queue-settlements', label: 'التسويات', count: queues.readySettlements },
    { id: 'queue-reviews', label: 'اعتراضات التقييمات', count: queues.openReviewChallenges },
    { id: 'payment-review', label: 'الدفعات', count: counts?.pendingPayments ?? 0 },
  ];
}
