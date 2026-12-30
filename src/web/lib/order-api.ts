import type { SellerChannel, ServiceMode } from '@domain/pricing/fees';
import type { DeliveryDetailsInput } from '@shared/contracts/shop';
import { clearCheckoutHold, readCheckoutHold } from '@web/lib/checkout-hold';
import { apiFetch } from '@web/lib/http';

export interface CartSellerGroup {
  sellerId: string;
  sellerDisplayName: string;
  sellerChannel: SellerChannel;
  serviceMode?: ServiceMode;
  items: Array<{
    cartItemId: string;
    removable?: boolean;
    listingId: string;
    variantId: string;
    titleAr: string;
    sizeLabel: string;
    colorAr: string;
    quantity: number;
    unitPriceAgorot: number;
    availableStock: number;
    offerId: string | null;
    offerExpired?: boolean;
    offerNoticeAr?: string;
    hasInspectionHold?: boolean;
    thumbUrl: string | null;
  }>;
}

export interface BuyerFulfillmentRestriction {
  codRestricted: boolean;
  requiresDeliveryPrepayment: boolean;
  shopPickupOnly: boolean;
}

export interface HeldSessionDto {
  checkoutSessionId: string;
  expiresAt: string;
  fulfillmentMethod: string;
  parcelFeeAgorot?: number;
  groups: CartSellerGroup[];
}

export function fetchCart(sessionId?: string) {
  const qs = sessionId ? `?session=${encodeURIComponent(sessionId)}` : '';
  return apiFetch<{
    groups: CartSellerGroup[];
    heldSession?: HeldSessionDto | null;
    defaultParcelDeliveryFeeAgorot?: number;
    buyerFulfillmentRestriction?: BuyerFulfillmentRestriction;
  }>(`/api/cart${qs}`);
}

export async function addToCart(payload: { listingId: string; variantId: string; quantity?: number; offerId?: string }) {
  const res = await apiFetch<{ cartItemId: string; cancelledCheckoutSessionIds?: string[]; restoredInspectionIds?: string[] }>('/api/cart/items', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const heldId = readCheckoutHold()?.checkoutSessionId;
  if (heldId && res.cancelledCheckoutSessionIds?.includes(heldId)) clearCheckoutHold();
  return res;
}

export function removeCartItem(cartItemId: string) {
  return apiFetch<{ ok: boolean; cancelledCheckoutSessionIds?: string[]; restoredInspectionIds?: string[] }>(
    `/api/cart/items/${encodeURIComponent(cartItemId)}`,
    {
      method: 'DELETE',
    },
  );
}

export function startCheckout(payload: {
  fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
  expectedItemsAgorot?: number;
  expectedDeliveryFeeAgorot?: number;
  items?: Array<{ listingId: string; variantId: string; quantity: number; offerId?: string }>;
}) {
  return apiFetch<{
    checkoutSessionId: string;
    expiresAt: string;
    fulfillmentMethod: string;
    items: Array<{ listingId: string; titleAr: string; quantity: number; unitPriceAgorot: number }>;
  }>('/api/checkout/start', { method: 'POST', body: JSON.stringify(payload) });
}

export function cancelCheckout(checkoutSessionId: string) {
  return apiFetch<{ ok: boolean; status: string; restoredInspectionIds: string[] }>(
    `/api/checkout/${encodeURIComponent(checkoutSessionId)}/cancel`,
    { method: 'POST' },
  );
}

/** Deliveries need an address; shop pickups send none. */
export function submitCheckout(checkoutSessionId: string, delivery?: DeliveryDetailsInput) {
  return apiFetch<{
    checkoutGroupId: string;
    orders: OrderDto[];
  }>(`/api/checkout/${encodeURIComponent(checkoutSessionId)}/submit`, { method: 'POST', body: JSON.stringify({ delivery }) });
}

export interface OrderDto {
  id: string;
  checkoutGroupId: string;
  buyerId?: string;
  sellerId: string;
  sellerChannel: SellerChannel;
  serviceMode: ServiceMode;
  fulfillmentMethod: string;
  status: string;
  custodyStatus?: string;
  paymentStatus?: string;
  subtotalAgorot: number;
  quotedDeliveryFeeAgorot?: number;
  deliveryFeeAgorot?: number;
  commissionAgorot?: number;
  sellerProceedsAgorot?: number;
  returnPolicyCode?: string;
  returnWindowHours?: number;
  isDisputed?: boolean;
  confirmedLate?: boolean;
  confirmedAt?: string | null;
  arrivedAtHubAt?: string | null;
  handedOverAt?: string | null;
  refundedAt?: string | null;
  hasPickupPhone?: boolean;
  confirmByAt: string;
  readyByAt: string;
  createdAt: string;
  items: Array<{
    id: string;
    listingId?: string;
    titleArSnapshot: string;
    sizeLabel: string;
    colorAr: string;
    quantity: number;
    unitPriceAgorot: number;
    lineTotalAgorot: number;
  }>;
}

export function fetchBuyerOrders() {
  return apiFetch<{
    items: OrderDto[];
    defaultParcelDeliveryFeeAgorot?: number;
    buyerFulfillmentRestriction?: BuyerFulfillmentRestriction;
  }>('/api/orders/buyer');
}

export function cancelBuyerOrder(orderId: string) {
  return apiFetch<{ status: string }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
}

export function fetchSellerOrders() {
  return apiFetch<{ items: OrderDto[] }>('/api/orders/seller');
}

export function confirmSellerOrder(orderId: string) {
  return apiFetch<{ status: string; confirmedLate?: boolean }>(
    `/api/seller/orders/${encodeURIComponent(orderId)}/confirm`,
    { method: 'POST' },
  );
}

export function markSellerOrderReadyForCourier(orderId: string, pickupPhone?: string) {
  return apiFetch<{ status: string; hasPickupPhone: boolean }>(
    `/api/seller/orders/${encodeURIComponent(orderId)}/ready-for-courier`,
    {
      method: 'POST',
      body: JSON.stringify(pickupPhone?.trim() ? { pickupPhone: pickupPhone.trim() } : {}),
    },
  );
}

export function cancelSellerOrder(orderId: string, reason: string) {
  return apiFetch<{ status: string }>(`/api/seller/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

// --- DV-03 API helpers ---

export interface ConsolidationGroupDto {
  checkoutGroupId: string;
  buyerId: string;
  fulfillmentMethod: string;
  status: string;
  consolidationStartedAt: string | null;
  consolidationExpiresAt: string | null;
  collectionStartedAt: string | null;
  collectionExpiresAt: string | null;
  remindersSentJson: string;
  extraShippingConsentAgorot: number;
  buyerDelayChoice: string | null;
}

export function fetchConsolidationGroup(checkoutGroupId: string) {
  return apiFetch<{
    group: ConsolidationGroupDto | null;
    orders: OrderDto[];
    defaultParcelDeliveryFeeAgorot?: number;
  }>(`/api/orders/groups/${encodeURIComponent(checkoutGroupId)}`);
}

export function submitDelayChoice(
  checkoutGroupId: string,
  payload: {
    choice: 'wait' | 'cancel_missing' | 'split_delivery' | 'collect_available_now';
    consentGiven?: boolean;
    consentedExtraFeeAgorot?: number;
  },
) {
  return apiFetch<{ group: ConsolidationGroupDto }>(
    `/api/orders/groups/${encodeURIComponent(checkoutGroupId)}/delay-choice`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}
