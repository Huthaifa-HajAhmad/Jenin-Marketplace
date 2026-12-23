import type { FulfillmentMethod } from '@web/components/cart/FulfillmentChooser';

interface PricedGroup {
  items: ReadonlyArray<{ unitPriceAgorot: number; quantity: number }>;
}

/**
 * What the buyer will pay. Pickup is free, the shop's combined parcel costs one fee, and a
 * direct courier costs one fee per group, because every group becomes a separate order.
 * The server applies the same rule when the orders are sent, and its result is final.
 */
export function cartTotals(groups: readonly PricedGroup[], method: FulfillmentMethod, parcelFeeAgorot: number) {
  const items = groups.flatMap((group) => group.items);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemsAgorot = items.reduce((sum, item) => sum + item.unitPriceAgorot * item.quantity, 0);
  const parcels = { shop_pickup: 0, hub_delivery: 1, direct_courier: groups.length }[method];
  const deliveryAgorot = parcels * parcelFeeAgorot;
  return { itemCount, itemsAgorot, deliveryAgorot, totalAgorot: itemsAgorot + deliveryAgorot };
}
