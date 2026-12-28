import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useReviewActions } from '@web/components/reviews/use-review-actions';
import { queryKeys } from '@web/lib/query-keys';
import {
  fetchMyReviewOrders,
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

/** The open order's seller reviews. */
function useReviewLookups(activeOrder: MyReviewOrderDto | null, account: ReturnType<typeof useAccount>) {
  const sellerReviews = useSellerReviews(activeOrder, account.verified);
  return { sellerReviews };
}

/** All state of the reviews page: the user's reviewable orders, the open one, lookups and actions. */
export function useReviewsPage() {
  const account = useAccount();
  const [searchParams] = useSearchParams();
  const myOrders = useQuery({
    queryKey: queryKeys.reviewsMine(account.userId),
    queryFn: fetchMyReviewOrders,
    enabled: account.verified,
  });
  const orders = myOrders.data?.orders ?? [];
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(() => searchParams.get('orderId'));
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
