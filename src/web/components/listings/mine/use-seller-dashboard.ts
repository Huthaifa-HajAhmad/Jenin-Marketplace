import { useQuery } from '@tanstack/react-query';
import { fetchMyListings, fetchOffersMine, fetchSellerInspections, fetchSellerOrders } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** The seller's listings, inspection requests on them, offers and orders. Nothing loads until the phone is verified. */
export function useSellerDashboard(userId: string | null, enabled: boolean) {
  const listings = useQuery({ queryKey: queryKeys.myListings(userId), queryFn: fetchMyListings, enabled });
  const inspections = useQuery({ queryKey: queryKeys.sellerInspections(userId), queryFn: fetchSellerInspections, enabled });
  const offers = useQuery({ queryKey: queryKeys.myOffers(userId), queryFn: fetchOffersMine, enabled });
  const orders = useQuery({ queryKey: queryKeys.sellerOrders(userId), queryFn: fetchSellerOrders, enabled });
  return { listings, inspections, offers, orders };
}

export type SellerDashboard = ReturnType<typeof useSellerDashboard>;
