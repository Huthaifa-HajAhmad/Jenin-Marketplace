import type { FulfillmentOption, ModerationStatus } from '../listings/rules';
import type { ListingType } from '../pricing/fees';

export const DONATION_REQUEST_STATUSES = [
  'pending',
  'selected',
  'declined',
  'cancelled',
  'released',
  'completed',
] as const;

export type DonationRequestStatus = (typeof DONATION_REQUEST_STATUSES)[number];

export const DONATION_FULFILLMENT_METHODS = ['shop_pickup', 'recipient_paid_delivery'] as const;
export type DonationFulfillmentMethod = (typeof DONATION_FULFILLMENT_METHODS)[number];

export const DONATION_STATUS_LABELS_AR: Record<DonationRequestStatus, string> = {
  pending: 'بانتظار اختيار المتبرع',
  selected: 'تم اختيارك وحجز القطعة سرياً',
  declined: 'لم يتم الاختيار',
  cancelled: 'ملغى من مقدّم الطلب',
  released: 'تم إلغاء الحجز',
  completed: 'تم التسليم وإغلاق التبرع',
};

export const DONATION_FULFILLMENT_LABELS_AR: Record<DonationFulfillmentMethod, string> = {
  shop_pickup: 'استلام مجاني من المحل (\u2066₪0\u2069)',
  recipient_paid_delivery: 'توصيل للمنزل على حساب المستلم',
};

export interface DonationFeeBreakdown {
  itemPriceAgorot: 0;
  platformCommissionAgorot: 0;
  deliveryFeeAgorot: number;
  recipientTotalAgorot: number;
  deliveryPayer: 'none' | 'recipient';
}

export function computeDonationFeeBreakdown(
  method: DonationFulfillmentMethod,
  defaultParcelDeliveryFeeAgorot: number,
): DonationFeeBreakdown {
  const safeDeliveryFee =
    method === 'recipient_paid_delivery'
      ? Math.max(0, Math.round(defaultParcelDeliveryFeeAgorot))
      : 0;

  return {
    itemPriceAgorot: 0,
    platformCommissionAgorot: 0,
    deliveryFeeAgorot: safeDeliveryFee,
    recipientTotalAgorot: safeDeliveryFee,
    deliveryPayer: method === 'recipient_paid_delivery' ? 'recipient' : 'none',
  };
}

export function validateDonationFulfillmentChoice(
  method: DonationFulfillmentMethod,
  listingFulfillmentOptions: readonly FulfillmentOption[],
): { ok: true } | { ok: false; error: string } {
  if (method === 'shop_pickup') {
    if (!listingFulfillmentOptions.includes('shop_pickup')) {
      return { ok: false, error: 'الاستلام من المحل غير متاح لهذا التبرع.' };
    }
    return { ok: true };
  }

  if (!listingFulfillmentOptions.includes('courier_delivery')) {
    return { ok: false, error: 'التوصيل عبر شركة الشحن غير متاح لهذا التبرع.' };
  }
  return { ok: true };
}

const ALLOWED_TRANSITIONS: Record<DonationRequestStatus, readonly DonationRequestStatus[]> = {
  pending: ['selected', 'declined', 'cancelled'],
  selected: ['completed', 'released', 'cancelled'],
  declined: [],
  cancelled: [],
  released: [],
  completed: [],
};

export function canTransitionDonationRequest(
  from: DonationRequestStatus,
  to: DonationRequestStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isActiveDonationReservation(status: DonationRequestStatus): boolean {
  return status === 'selected' || status === 'completed';
}

export function isDonationListingAvailable(
  listing: {
    listingType: ListingType;
    moderationStatus: ModerationStatus;
    expiresAt: string;
  },
  hasActiveReservation: boolean,
  now: Date,
): { ok: true } | { ok: false; error: string; status: 400 | 409 } {
  if (listing.listingType !== 'donation') {
    return { ok: false, error: 'هذا الإعلان ليس من نوع تبرع مجاني.', status: 400 };
  }
  if (listing.moderationStatus !== 'active') {
    return { ok: false, error: 'هذا التبرع غير متاح حالياً أو تم إغلاقه.', status: 409 };
  }
  if (new Date(listing.expiresAt).getTime() <= now.getTime()) {
    return { ok: false, error: 'انتهت صلاحية إعلان التبرع هذا.', status: 409 };
  }
  if (hasActiveReservation) {
    return { ok: false, error: 'هذا التبرع محجوز أو مكتمل حالياً.', status: 409 };
  }
  return { ok: true };
}
