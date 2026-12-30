import { useQueries } from '@tanstack/react-query';
import { computeFulfillmentSupport } from '@web/components/cart/fulfillment-support';
import { fetchListingById, type BuyerFulfillmentRestriction, type CartSellerGroup } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

const LISTING_STALE_MS = 60_000;

/** Which delivery methods every listing in the cart allows, read from each listing's details. */
export function useFulfillmentSupport(
  groups: readonly CartSellerGroup[],
  enabled: boolean,
  restriction?: BuyerFulfillmentRestriction | null,
) {
  const listingIds = [...new Set(groups.flatMap((group) => group.items.map((item) => item.listingId)))];
  const listingQueries = useQueries({
    queries: listingIds.map((id) => ({
      queryKey: queryKeys.listing(id),
      queryFn: () => fetchListingById(id),
      staleTime: LISTING_STALE_MS,
      enabled,
    })),
  });
  return computeFulfillmentSupport(
    listingQueries.map((query) => {
      const options: unknown = query.data?.listing?.fulfillmentOptions;
      return Array.isArray(options) ? options : null;
    }),
    restriction,
    { allManaged: groups.length > 0 && groups.every((group) => group.serviceMode === 'managed') },
  );
}
