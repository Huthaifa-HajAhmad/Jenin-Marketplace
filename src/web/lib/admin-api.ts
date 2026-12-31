import type { OrderCloseCause } from '@domain/orders/closing';
import type { PendingPhoneRequestsResponse } from '@shared/contracts/api';
import { apiFetch } from '@web/lib/http';
import type { ConsolidationGroupDto, OrderDto } from '@web/lib/order-api';

export interface AdminPhoneConfirmationItem {
  id: string;
  challengeId: string;
  phoneMasked: string;
  staffActor: string;
  evidenceNote: string | null;
  confirmedAt: string;
}

export interface AdminBuyerSearchItem {
  id: string;
  aliasName: string;
  area: string;
  phoneMasked: string;
}

export function searchAdminBuyers(query: string) {
  return apiFetch<{ items: AdminBuyerSearchItem[] }>(
    `/api/admin/buyers/search?q=${encodeURIComponent(query)}`,
  );
}

export function fetchAdminPhoneRequests() {
  return apiFetch<PendingPhoneRequestsResponse>('/api/admin/phone-requests');
}

export function fetchAdminPhoneConfirmations() {
  return apiFetch<{ items: AdminPhoneConfirmationItem[] }>('/api/admin/phone-confirmations');
}

export function confirmAdminPhoneRequest(payload: {
  reference: string;
  senderPhone: string;
  note?: string;
}) {
  return apiFetch<{ ok: boolean }>('/api/admin/phone-confirmations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdminInviteLookupItem {
  userId: string;
  role: string;
  aliasName: string;
  phoneE164: string;
  invitationId: string | null;
  access: 'invited' | 'revoked_or_uninvited';
}

export function issueAdminInvitation() {
  return apiFetch<{ id: string; inviteUrl: string }>('/api/admin/invitations', {
    method: 'POST',
  });
}

export function lookupAdminInvitation(phone: string) {
  return apiFetch<{ item: AdminInviteLookupItem }>(
    `/api/admin/invitations/lookup?phone=${encodeURIComponent(phone)}`,
  );
}

export function revokeAdminInvitation(id: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/invitations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function deleteRevokedInvitedUser(phone: string) {
  return apiFetch<{ ok: boolean; deletedUserId: string }>('/api/admin/invitations/delete-revoked-user', {
    method: 'POST',
    body: JSON.stringify({ phone, confirm: true }),
  });
}

export function fetchAdminModerationListings(status = 'pending_review') {
  return apiFetch<{
    items: Array<{
      id: string;
      titleAr: string;
      category: string;
      sellerChannel: 'personal' | 'merchant';
      listingType: 'sale' | 'donation';
      serviceMode: 'self' | 'managed';
      priceAgorot: number;
      regularPriceAgorot: number | null;
      discountPct: number | null;
      area: string;
      moderationStatus: string;
      archiveReason?: string | null;
      managedIntakeAt?: string | null;
      createdAt: string;
      sellerAlias: string;
      shopName: string | null;
      isApprovedMerchant: boolean;
      thumbUrl?: string | null;
      photoCount?: number;
      missingMeasurements?: string[];
    }>;
  }>(`/api/admin/moderation/listings?status=${encodeURIComponent(status)}`);
}

export function decideModerationListing(
  listingId: string,
  payload: { decision: 'approve' | 'reject'; note?: string; markInspected?: boolean },
) {
  return apiFetch<{ moderationStatus: string }>(
    `/api/admin/moderation/listings/${encodeURIComponent(listingId)}/decision`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function recordManagedIntake(
  listingId: string,
  payload?: {
    estimatedValueAgorot?: number;
    note?: string;
    photoIds?: string[];
    measurements?: Record<string, number>;
  },
) {
  return apiFetch<{ listingId: string; moderationStatus: string; managedIntakeAt: string }>(
    `/api/admin/managed/${encodeURIComponent(listingId)}/intake`,
    { method: 'POST', body: JSON.stringify(payload ?? {}) },
  );
}

export function fetchAdminMerchants() {
  return apiFetch<{
    items: Array<{
      id: string;
      aliasName: string;
      shopName: string | null;
      area: string;
      merchantProofNote: string | null;
      merchantApplicationStatus: string;
      isApprovedMerchant: boolean;
      createdAt: string;
    }>;
  }>('/api/admin/merchants');
}

export function decideMerchant(userId: string, decision: 'approve' | 'reject', note?: string) {
  return apiFetch<{ isApprovedMerchant: boolean }>(
    `/api/admin/merchants/${encodeURIComponent(userId)}/decision`,
    { method: 'POST', body: JSON.stringify({ decision, ...(note?.trim() ? { note: note.trim() } : {}) }) },
  );
}

export function fetchAdminReports() {
  return apiFetch<{
    items: Array<{
      id: string;
      listingId: string;
      listingTitle: string;
      reason: string;
      details: string;
      status: string;
      createdAt: string;
      thumbUrl?: string | null;
    }>;
  }>('/api/admin/reports');
}

export function resolveReport(
  reportId: string,
  payload: {
    resolution: 'dismissed' | 'action_taken';
    note: string;
    archiveListing?: boolean;
    flagSeller?: boolean;
  },
) {
  return apiFetch<{ ok: boolean }>(`/api/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export const ADMIN_ORDERS_PAGE_SIZE = 50;

export function fetchAdminOrders(state: 'open' | 'finished', offset: number) {
  return apiFetch<{
    /** All matching orders, also those on later pages. */
    total: number;
    items: Array<
      OrderDto & {
        custodyStatus: string;
        isDisputed: boolean;
        disputeReason: string | null;
        hasBlockingDisputeCase?: boolean;
        buyerAlias: string;
        sellerDisplayName?: string;
        sellerArea?: string | null;
        sellerPhone?: string | null;
        buyerPhone?: string | null;
        isParcelIncomplete?: boolean; groupOrderCount?: number;
        /** The buyer may collect the item until this moment. Null while it is not at the shop. */
        collectionExpiresAt: string | null;
        /** Only for a delivery that has not arrived yet. */
        delivery: { town: string; landmark: string; phone: string } | null;
      }
    >;
  }>(`/api/admin/orders?state=${state}&offset=${offset}&limit=${ADMIN_ORDERS_PAGE_SIZE}`);
}

/** Ends an unpaid order and puts its item back on sale. */
export function closeAdminOrder(orderId: string, cause: OrderCloseCause) {
  return apiFetch<{ status: 'cancelled' }>(`/api/admin/orders/${encodeURIComponent(orderId)}/close`, {
    method: 'POST',
    body: JSON.stringify({ cause }),
  });
}

export function markOrderArrivedAtHub(orderId: string) {
  return apiFetch<{ group: ConsolidationGroupDto }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/arrive-hub`,
    { method: 'POST' },
  );
}

export function dispatchAdminOrderToCourier(orderId: string) {
  return apiFetch<{ orderId: string; status: string; custodyStatus: string }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/dispatch-courier`,
    { method: 'POST' },
  );
}

export function completeOrderHandover(
  orderId: string,
  payload: {
    custodian: 'shop' | 'courier';
    actualCollectedAgorot: number;
    receiptRef?: string;
    deliveryFeeAgorot: number;
  },
) {
  return apiFetch<{ receiptRef: string; sellerProceedsAgorot: number }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/handover`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function fetchCourierCash() {
  return apiFetch<{
    items: Array<{ orderId: string; titleAr: string; buyerAlias: string; amountAgorot: number; collectedAt: string }>;
  }>('/api/admin/courier-cash');
}

/** Records that the courier's money for this order is now at the shop. */
export function recordCourierRemittance(orderId: string) {
  return apiFetch<{ amountAgorot: number }>(`/api/admin/orders/${encodeURIComponent(orderId)}/courier-remittance`, { method: 'POST' });
}

export function placeDisputeHold(orderId: string, reason: string) {
  return apiFetch<{ orderId: string; isDisputed: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/dispute-hold`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );
}

export function fetchAdminSettlements() {
  return apiFetch<{
    settlements: Array<{
      id: string;
      sellerId: string;
      sellerAlias: string;
      shopName: string | null;
      payoutMethod: string;
      payableAgorot: number;
      transferFeeAgorot: number;
      netDisbursedAgorot: number;
      disputedHeldAgorot: number;
      status: string;
      invalidationReason?: string | null;
      payoutReceiptRef: string | null;
      createdAt: string;
    }>;
    eligibleSellers: Array<{ sellerId: string; aliasName: string }>;
  }>('/api/admin/settlements');
}

export function runWeeklySettlement(sellerId: string) {
  return apiFetch<{ settlement: { id: string } }>('/api/admin/settlements/run-weekly', {
    method: 'POST',
    body: JSON.stringify({ sellerId }),
  });
}

export function markSettlementPaid(settlementId: string, receiptRef?: string) {
  return apiFetch<{ settlementId: string; payoutReceiptRef: string }>(
    `/api/admin/settlements/${encodeURIComponent(settlementId)}/mark-paid`,
    { method: 'POST', body: JSON.stringify({ receiptRef }) },
  );
}
