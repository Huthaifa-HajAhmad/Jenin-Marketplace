import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useReviewActions } from '@web/components/reviews/use-review-actions';
import { queryKeys } from '@web/lib/query-keys';
import {
  fetchAdminReviewChallenges,
  fetchMyReviewOrders,
  fetchPrivateBuyerFeedback,
  fetchPublicSellerReviews,
  type MyReviewOrderDto,
} from '@web/lib/review-api';
import { useAccount } from '@web/lib/use-account';

/** The public reviews of the open order's seller. */
function useSellerReviews(activeOrder: MyReviewOrderDto | null, verified: boolean) {
  const targetSellerId = activeOrder?.sellerId ?? null;
  const targetSellerChannel = activeOrder?.sellerChannel;
  return useQuery({
    queryKey: queryKeys.sellerReviews(targetSellerId ?? '', targetSellerChannel),
    queryFn: () => fetchPublicSellerReviews(targetSellerId!, targetSellerChannel),
    enabled: Boolean(targetSellerId && verified),
  });
}

/** The open order's seller reviews and, for staff, a buyer's private record and the challenge queue. */
function useReviewLookups(activeOrder: MyReviewOrderDto | null, account: ReturnType<typeof useAccount>) {
  const { userId, isStaff, verified } = account;
  const sellerReviews = useSellerReviews(activeOrder, verified);
  const [lookupBuyerId, setLookupBuyerId] = useState('');
  const targetBuyerId = lookupBuyerId.trim() || activeOrder?.buyerId || null;
  const privateBuyer = useQuery({
    queryKey: queryKeys.privateBuyerFeedback(userId, targetBuyerId ?? ''),
    queryFn: () => fetchPrivateBuyerFeedback(targetBuyerId!),
    enabled: Boolean(isStaff && targetBuyerId),
  });
  const adminChallenges = useQuery({
    queryKey: queryKeys.adminReviewChallenges(),
    queryFn: fetchAdminReviewChallenges,
    enabled: Boolean(isStaff),
  });
  return { sellerReviews, lookupBuyerId, setLookupBuyerId, privateBuyer, adminChallenges };
}

/** All state of the reviews page: the user's reviewable orders, the open one, lookups and actions. */
export function useReviewsPage() {
  const account = useAccount();
  const myOrders = useQuery({
    queryKey: queryKeys.reviewsMine(account.userId),
    queryFn: fetchMyReviewOrders,
    enabled: account.verified,
  });
  const orders = myOrders.data?.orders ?? [];
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const activeOrder = orders.find((o) => o.orderId === selectedOrderId) ?? orders[0] ?? null;
  const lookups = useReviewLookups(activeOrder, account);
  const actions = useReviewActions(activeOrder);
  return {
    ...account, myOrders, orders, activeOrder, lookups, actions,
    selectOrder: (orderId: string) => {
      setSelectedOrderId(orderId);
      actions.feedback.clear();
    },
  };
}

export type ReviewsPageState = ReturnType<typeof useReviewsPage>;
