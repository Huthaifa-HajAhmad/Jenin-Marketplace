import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModerationStatus } from '@web/components/admin/ListingsQueue';
import { useAdminOrders } from '@web/components/admin/use-admin-orders';
import { fetchAdminDonationDeliveries } from '@web/lib/donation-api';
import {
  fetchAdminInspections,
  fetchAdminMerchants,
  fetchAdminModerationListings,
  fetchAdminReports,
  fetchAdminSettlements,
  fetchCourierCash,
} from '@web/lib/api';
import { invalidateAfterAdminMutation, queryKeys } from '@web/lib/query-keys';
import { fetchAdminReviewChallenges } from '@web/lib/review-api';

const ADMIN_POLL_MS = 30_000;

function itemsOf<T>(data: { items: readonly T[] } | undefined): readonly T[] {
  return data?.items ?? [];
}

/** Every staff queue. The user id is part of each key, so one staff member never sees another's cached queues. */
export function useAdminQueues(userId: string | null, listingStatus: ModerationStatus) {
  const qc = useQueryClient();
  const poll = { refetchInterval: ADMIN_POLL_MS, refetchIntervalInBackground: false } as const;
  const listings = useQuery({
    queryKey: [...queryKeys.adminListings(listingStatus), userId],
    queryFn: () => fetchAdminModerationListings(listingStatus),
    ...poll,
  });
  const merchants = useQuery({ queryKey: [...queryKeys.adminMerchants(), userId], queryFn: fetchAdminMerchants, ...poll });
  const reports = useQuery({ queryKey: [...queryKeys.adminReports(), userId], queryFn: fetchAdminReports, ...poll });
  const inspections = useQuery({ queryKey: [...queryKeys.adminInspections(), userId], queryFn: fetchAdminInspections, ...poll });
  const donationDeliveries = useQuery({ queryKey: ['admin-donation-deliveries', userId], queryFn: fetchAdminDonationDeliveries, ...poll });
  const openOrders = useAdminOrders(userId, 'open');
  const finishedOrders = useAdminOrders(userId, 'finished');
  const courierCash = useQuery({ queryKey: [...queryKeys.adminCourierCash(), userId], queryFn: fetchCourierCash, ...poll });
  const settlements = useQuery({ queryKey: [...queryKeys.adminSettlements(), userId], queryFn: fetchAdminSettlements, ...poll });
  const reviewChallenges = useQuery({ queryKey: [...queryKeys.adminReviewChallenges(), userId], queryFn: fetchAdminReviewChallenges, ...poll });
  const all = [listings, merchants, reports, inspections, donationDeliveries, courierCash, settlements, reviewChallenges];
  const firstError = all.find((q) => q.isError)?.error ?? openOrders.error ?? finishedOrders.error;
  const errorMessage = firstError instanceof Error ? firstError.message : undefined;
  return {
    listingItems: itemsOf(listings.data),
    merchantItems: itemsOf(merchants.data),
    reportItems: itemsOf(reports.data),
    inspectionItems: itemsOf(inspections.data),
    donationDeliveryItems: itemsOf(donationDeliveries.data),
    openOrders,
    finishedOrders,
    courierCashItems: itemsOf(courierCash.data),
    settlements: settlements.data,
    readySettlements: settlements.data?.settlements.filter((s) => s.status === 'ready').length ?? 0,
    openReviewChallenges: reviewChallenges.data?.items.filter((c) => c.status === 'open').length ?? 0,
    errorMessage,
    isFetching: all.some((q) => q.isFetching) || Boolean(openOrders.isFetching || finishedOrders.isFetching),
    refreshAll: () => {
      void invalidateAfterAdminMutation(qc);
    },
  };
}

export type AdminQueues = ReturnType<typeof useAdminQueues>;
