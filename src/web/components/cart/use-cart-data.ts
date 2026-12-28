import { useQuery } from '@tanstack/react-query';
import { fetchBuyerInspections, fetchBuyerOrders, fetchCart, fetchOffersMine } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** The buyer's cart, orders, inspection requests and own price offers. Nothing loads until verified. */
export function useCartData(
  userId: string | null,
  enabled: boolean,
  options?: { includeCart?: boolean; activeSessionId?: string | null },
) {
  const includeCart = options?.includeCart ?? true;
  const activeSessionId = options?.activeSessionId ?? null;
  const cartQuery = useQuery({
    queryKey: activeSessionId ? [...queryKeys.cart(userId), activeSessionId] : queryKeys.cart(userId),
    queryFn: () => fetchCart(activeSessionId ?? undefined),
    enabled: enabled && includeCart,
  });
  const ordersQuery = useQuery({ queryKey: queryKeys.buyerOrders(userId), queryFn: fetchBuyerOrders, enabled });
  const inspectionsQuery = useQuery({
    queryKey: queryKeys.buyerInspections(userId),
    queryFn: fetchBuyerInspections,
    enabled,
  });
  const offersQuery = useQuery({ queryKey: queryKeys.myOffers(userId), queryFn: fetchOffersMine, enabled });
  return {
    cartQuery,
    ordersQuery,
    inspectionsQuery,
    offersQuery,
    cart: cartQuery.data,
    groups: cartQuery.data?.groups ?? [],
    orders: ordersQuery.data?.items ?? [],
    rawInspections: inspectionsQuery.data?.items ?? [],
    offers: (offersQuery.data?.items ?? []).filter((offer) => offer.buyerId === userId),
  };
}
