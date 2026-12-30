import type { ModerationStatus } from '@web/components/admin/ListingsQueue';
import type { QueueChip } from '@web/components/admin/QueueSummary';
import type { AdminQueues } from '@web/components/admin/use-admin-queues';
import type { InspectionRecordDto } from '@web/lib/api';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

export type AdminTab = 'ops' | 'finance' | 'team';

export interface AdminTabCounts {
  ops: number;
  finance: number;
  team: number;
}

/** Only inspections awaiting a staff report or unpaid requester fee need action. */
export function isActionableInspection(
  item: Pick<InspectionRecordDto, 'status' | 'feePayer' | 'feeCollectionStatus'>,
): boolean {
  return item.status === 'confirmed_reserved' || (item.feePayer === 'requester' && item.feeCollectionStatus === 'pending');
}

export function adminTabCounts({ queues, counts, listingStatus, waitingPhones }: {
  queues: AdminQueues;
  counts: NavCountsDto['adminQueues'] | undefined;
  listingStatus: ModerationStatus;
  waitingPhones: number | undefined;
}): AdminTabCounts {
  const pendingListings = listingStatus === 'pending_review' ? queues.listingItems.length : (counts?.pendingListings ?? 0);
  const openReports = queues.reportItems.filter((r) => r.status === 'open').length;
  const openInspections = queues.inspectionItems.filter(isActionableInspection).length;
  return {
    ops: pendingListings + openInspections + queues.openOrders.total + openReports + queues.donationDeliveryItems.filter((d) => d.status === 'selected').length,
    finance: queues.courierCashItems.length + queues.readySettlements + (counts?.pendingPayments ?? 0),
    team: (waitingPhones ?? 0) + queues.merchantItems.length + queues.openReviewChallenges,
  };
}

/** Queues that are hidden when empty and listed together in one "nothing here" row instead. */
export function collapsibleQueues(q: AdminQueues) {
  return [
    { id: 'queue-reports', label: 'البلاغات', count: q.reportItems.filter((r) => r.status === 'open').length, total: q.reportItems.length },
    { id: 'queue-inspections', label: 'طلبات الفحص', count: q.inspectionItems.filter(isActionableInspection).length, total: q.inspectionItems.length },
    { id: 'queue-orders', label: 'الطلبات', count: q.openOrders.total, total: q.openOrders.total + q.finishedOrders.total },
    { id: 'queue-donation-deliveries', label: 'توصيل التبرعات', count: q.donationDeliveryItems.filter((d) => d.status === 'selected').length, total: q.donationDeliveryItems.length },
  ];
}

/** The counters shown at the top of the currently active tab. */
export function queueChips({ tab, queues, counts, listingStatus, waitingPhones, visible }: {
  tab: AdminTab;
  queues: AdminQueues;
  counts: NavCountsDto['adminQueues'] | undefined;
  listingStatus: ModerationStatus;
  /** Left out when this server does not confirm numbers by hand. */
  waitingPhones: number | undefined;
  visible: ReadonlyArray<{ id: string; label: string; count: number }>;
}): QueueChip[] {
  if (tab === 'finance') {
    return [
      { id: 'queue-courier-cash', label: 'نقود مع التوصيل', count: queues.courierCashItems.length },
      { id: 'queue-settlements', label: 'التسويات', count: queues.readySettlements },
      { id: 'payment-review', label: 'الدفعات', count: counts?.pendingPayments ?? 0 },
    ];
  }
  if (tab === 'team') {
    return [
      ...(waitingPhones === undefined ? [] : [{ id: 'queue-phones', label: 'أرقام بانتظار التأكيد', count: waitingPhones }]),
      { id: 'queue-merchants', label: 'طلبات المحلات', count: queues.merchantItems.length },
      { id: 'queue-reviews', label: 'اعتراضات التقييمات', count: queues.openReviewChallenges },
    ];
  }
  return [
    { id: 'queue-listings', label: 'الإعلانات', count: listingStatus === 'pending_review' ? queues.listingItems.length : (counts?.pendingListings ?? 0) },
    ...visible.map(({ id, label, count }) => ({ id, label, count })),
  ];
}
