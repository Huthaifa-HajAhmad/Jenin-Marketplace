import { useQuery } from '@tanstack/react-query';
import type { ModerationStatus } from '@web/components/admin/ListingsQueue';
import { useAdminOrders } from '@web/components/admin/use-admin-orders';
import {
  fetchAdminInspections,
  fetchAdminMerchants,
  fetchAdminModerationListings,
  fetchAdminReports,
  fetchAdminSettlements,
  fetchCourierCash,
} from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { fetchAdminReviewChallenges } from '@web/lib/review-api';

function itemsOf<T>(data: { items: readonly T[] } | undefined): readonly T[] {
  return data?.items ?? [];
}

/** Every staff queue. The user id is part of each key, so one staff member never sees another's cached queues. */
export function useAdminQueues(userId: string | null, listingStatus: ModerationStatus) {
  const listings = useQuery({
    queryKey: [...queryKeys.adminListings(listingStatus), userId],
    queryFn: () => fetchAdminModerationListings(listingStatus),
  });
  const merchants = useQuery({ queryKey: [...queryKeys.adminMerchants(), userId], queryFn: fetchAdminMerchants });
  const reports = useQuery({ queryKey: [...queryKeys.adminReports(), userId], queryFn: fetchAdminReports });
  const inspections = useQuery({ queryKey: [...queryKeys.adminInspections(), userId], queryFn: fetchAdminInspections });
  const openOrders = useAdminOrders(userId, 'open');
  const finishedOrders = useAdminOrders(userId, 'finished');
  const courierCash = useQuery({ queryKey: [...queryKeys.adminCourierCash(), userId], queryFn: fetchCourierCash });
  const settlements = useQuery({ queryKey: [...queryKeys.adminSettlements(), userId], queryFn: fetchAdminSettlements });
  const reviewChallenges = useQuery({ queryKey: [...queryKeys.adminReviewChallenges(), userId], queryFn: fetchAdminReviewChallenges });
  return {
    listingItems: itemsOf(listings.data),
    merchantItems: itemsOf(merchants.data),
    reportItems: itemsOf(reports.data),
    inspectionItems: itemsOf(inspections.data),
    openOrders,
    finishedOrders,
    courierCashItems: itemsOf(courierCash.data),
    settlements: settlements.data,
    readySettlements: settlements.data?.settlements.filter((s) => s.status === 'ready').length ?? 0,
    openReviewChallenges: reviewChallenges.data?.items.filter((c) => c.status === 'open').length ?? 0,
  };
}

export type AdminQueues = ReturnType<typeof useAdminQueues>;
