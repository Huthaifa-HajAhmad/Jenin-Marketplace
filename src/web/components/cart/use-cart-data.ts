import { useQuery } from '@tanstack/react-query';
import { fetchBuyerInspections, fetchBuyerOrders, fetchCart, fetchOffersMine } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** The buyer's cart, orders, inspection requests and own price offers. Nothing loads until the phone is verified. */
export function useCartData(userId: string | null, enabled: boolean) {
  const { data: cart } = useQuery({ queryKey: queryKeys.cart(userId), queryFn: fetchCart, enabled });
  const { data: ordersData } = useQuery({ queryKey: queryKeys.buyerOrders(userId), queryFn: fetchBuyerOrders, enabled });
  const { data: inspectionsData } = useQuery({
    queryKey: queryKeys.buyerInspections(userId),
    queryFn: fetchBuyerInspections,
    enabled,
  });
  const { data: offersData } = useQuery({ queryKey: queryKeys.myOffers(userId), queryFn: fetchOffersMine, enabled });
  return {
    cart,
    groups: cart?.groups ?? [],
    orders: ordersData?.items ?? [],
    rawInspections: inspectionsData?.items ?? [],
    offers: (offersData?.items ?? []).filter((offer) => offer.buyerId === userId),
  };
}
