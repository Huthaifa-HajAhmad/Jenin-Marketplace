import type { FulfillmentOption } from '@domain/listings/rules';
import type { FulfillmentMethod, MethodSupport } from '@web/components/cart/FulfillmentChooser';
import type { BuyerFulfillmentRestriction } from '@web/lib/order-api';

const METHODS: readonly FulfillmentMethod[] = ['shop_pickup', 'hub_delivery', 'direct_courier'];

/**
 * Which receiving methods every item in the cart allows. `null` means the listing's options
 * are not known (still loading or failed): that item never blocks a method, and the server checks it again.
 */
export function computeFulfillmentSupport(
  optionsPerItem: ReadonlyArray<readonly FulfillmentOption[] | null>,
  restriction?: BuyerFulfillmentRestriction | null,
): Record<FulfillmentMethod, MethodSupport> {
  const known = optionsPerItem.filter((options): options is readonly FulfillmentOption[] => options !== null);
  const pickupOk = known.every((options) => options.includes('shop_pickup'));
  const courierOk = known.every((options) => options.includes('courier_delivery'));
  const noPickup: MethodSupport = { supported: false, reason: 'غير متاح: بعض القطع تُسلَّم بالتوصيل فقط' };
  const reliabilityRestricted = Boolean(restriction?.codRestricted || restriction?.shopPickupOnly);
  const noCourier: MethodSupport = reliabilityRestricted
    ? pickupOk
      ? { supported: false, reason: 'متاح الاستلام المجاني من المحل حالياً' }
      : { supported: false, reason: 'التوصيل غير متاح حالياً؛ أزل القطع التي تُسلَّم بالتوصيل فقط لإتمام الطلب بالاستلام من المحل' }
    : { supported: false, reason: 'غير متاح: بعض القطع للاستلام من المحل فقط' };
  const deliveryAllowed = courierOk && !reliabilityRestricted;
  return {
    shop_pickup: pickupOk ? { supported: true } : noPickup,
    hub_delivery: deliveryAllowed ? { supported: true } : noCourier,
    direct_courier: deliveryAllowed ? { supported: true } : noCourier,
  };
}

/** Keeps the buyer's choice when it is still allowed, otherwise moves to the first allowed method. */
export function pickEffectiveMethod(
  selected: FulfillmentMethod,
  support: Record<FulfillmentMethod, MethodSupport>,
): FulfillmentMethod {
  if (support[selected].supported) return selected;
  return METHODS.find((method) => support[method].supported) ?? selected;
}
