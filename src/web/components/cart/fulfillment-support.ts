import type { FulfillmentOption } from '@domain/listings/rules';
import type { FulfillmentMethod, MethodSupport } from '@web/components/cart/FulfillmentChooser';
import type { BuyerFulfillmentRestriction } from '@web/lib/order-api';

const METHODS: readonly FulfillmentMethod[] = ['shop_pickup', 'hub_delivery', 'direct_courier'];

export type FulfillmentSupportInput =
  | readonly FulfillmentOption[]
  | null
  | {
      options: readonly FulfillmentOption[] | null;
      serviceMode?: 'self' | 'managed';
      hasInspectionHold?: boolean;
    };

/**
 * Which receiving methods every item in the cart allows. `null` means the listing's options
 * are not known (still loading or failed): that item never blocks a method, and the server checks it again.
 */
export function computeFulfillmentSupport(
  optionsPerItem: ReadonlyArray<FulfillmentSupportInput>,
  restriction?: BuyerFulfillmentRestriction | null,
  context?: { hasInspectionHold?: boolean; allManaged?: boolean },
): Record<FulfillmentMethod, MethodSupport> {
  const normalized: Array<{
    options: readonly FulfillmentOption[] | null;
    serviceMode?: 'self' | 'managed';
    hasInspectionHold?: boolean;
  }> = optionsPerItem.map((entry) =>
    entry === null || Array.isArray(entry)
      ? { options: entry, serviceMode: undefined, hasInspectionHold: false }
      : (entry as { options: readonly FulfillmentOption[] | null; serviceMode?: 'self' | 'managed'; hasInspectionHold?: boolean }),
  );
  const known = normalized.filter(
    (entry): entry is { options: readonly FulfillmentOption[]; serviceMode?: 'self' | 'managed'; hasInspectionHold?: boolean } =>
      entry.options !== null,
  );
  const pickupOk = known.every((entry) => entry.options.includes('shop_pickup'));
  const courierOk = known.every((entry) => entry.options.includes('courier_delivery'));
  const noPickup: MethodSupport = { supported: false, reason: 'غير متاح: بعض القطع تُسلَّم بالتوصيل فقط' };
  const reliabilityRestricted = Boolean(restriction?.codRestricted || restriction?.shopPickupOnly);
  const noCourier: MethodSupport = reliabilityRestricted
    ? pickupOk
      ? { supported: false, reason: 'متاح الاستلام المجاني من المحل حالياً' }
      : { supported: false, reason: 'التوصيل غير متاح حالياً؛ أزل القطع التي تُسلَّم بالتوصيل فقط لإتمام الطلب بالاستلام من المحل' }
    : { supported: false, reason: 'غير متاح: بعض القطع للاستلام من المحل فقط' };
  const noHub: MethodSupport = reliabilityRestricted || !courierOk
    ? noCourier
    : { supported: false, reason: 'غير متاح: إحدى القطع لا تدعم التسليم عبر محل جنين' };
  const deliveryAllowed = courierOk && !reliabilityRestricted;
  const hubAllowed =
    deliveryAllowed &&
    known.every(
      (entry) =>
        entry.options.includes('courier_delivery') &&
        (entry.options.includes('shop_pickup') ||
          entry.serviceMode === 'managed' ||
          Boolean(entry.hasInspectionHold) ||
          Boolean(context?.hasInspectionHold) ||
          Boolean(context?.allManaged)),
    );
  return {
    shop_pickup: pickupOk ? { supported: true } : noPickup,
    hub_delivery: hubAllowed ? { supported: true } : noHub,
    direct_courier: deliveryAllowed ? { supported: true } : noCourier,
  };
}

/** Shows hub consolidation only for multi-seller carts where every seller can drop off at the Jenin shop. */
export function visibleFulfillmentMethods(
  groupCount: number,
  support: Record<FulfillmentMethod, MethodSupport>,
): readonly FulfillmentMethod[] {
  if (groupCount > 1 && support.hub_delivery.supported) {
    return METHODS;
  }
  return ['shop_pickup', 'direct_courier'];
}

/** Keeps the buyer's choice when it is still visible & allowed, otherwise moves to the first allowed method. */
export function pickEffectiveMethod(
  selected: FulfillmentMethod,
  support: Record<FulfillmentMethod, MethodSupport>,
  visibleMethods: readonly FulfillmentMethod[] = METHODS,
): FulfillmentMethod {
  if (visibleMethods.includes(selected) && support[selected].supported) return selected;
  return visibleMethods.find((method) => support[method].supported) ?? visibleMethods[0] ?? selected;
}
