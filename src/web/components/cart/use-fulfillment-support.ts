import { useQueries } from '@tanstack/react-query';
import type { FulfillmentOption } from '@domain/listings/rules';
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
  const optionsByListingId = new Map<string, readonly FulfillmentOption[] | null>();
  listingIds.forEach((id, index) => {
    const options: unknown = listingQueries[index]?.data?.listing?.fulfillmentOptions;
    optionsByListingId.set(id, Array.isArray(options) ? options : null);
  });
  return computeFulfillmentSupport(
    groups.flatMap((group) =>
      group.items.map((item) => ({
        options: optionsByListingId.get(item.listingId) ?? null,
        serviceMode: group.serviceMode,
        hasInspectionHold: Boolean(item.hasInspectionHold),
      })),
    ),
    restriction,
  );
}
