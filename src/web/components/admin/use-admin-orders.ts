import { useInfiniteQuery } from '@tanstack/react-query';
import type { AdminOrder } from '@web/components/admin/OrderRow';
import { ADMIN_ORDERS_PAGE_SIZE, fetchAdminOrders } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** The part of a long order list that is on screen. `loadMore` is missing when nothing is left to load. */
export interface OrderPages {
  orders: readonly AdminOrder[];
  total: number;
  loadMore?: () => void;
  isLoadingMore?: boolean;
  isFetching?: boolean;
  error?: Error;
}

/** Open or finished orders for staff, the newest first, loaded page by page. */
export function useAdminOrders(userId: string | null, state: 'open' | 'finished'): OrderPages {
  const query = useInfiniteQuery({
    queryKey: queryKeys.adminOrders(userId, state),
    queryFn: ({ pageParam }) => fetchAdminOrders(state, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.length * ADMIN_ORDERS_PAGE_SIZE;
      return loaded < lastPage.total ? loaded : undefined;
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  return {
    orders: query.data?.pages.flatMap((page) => page.items) ?? [],
    total: query.data?.pages.at(-1)?.total ?? 0,
    loadMore: query.hasNextPage ? () => void query.fetchNextPage() : undefined,
    isLoadingMore: query.isFetchingNextPage,
    isFetching: query.isFetching,
    error: query.error instanceof Error ? query.error : undefined,
  };
}
