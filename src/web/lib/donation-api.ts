import type {
  DonationFulfillmentMethod,
  DonationRequestStatus,
} from '@domain/donations/rules';
import type { ConditionGrade, DefectCode, FulfillmentOption, MeasurementKey } from '@domain/listings/rules';
import { apiFetch } from '@web/lib/http';

export interface DonationPhotoDto {
  id: string;
  displayUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export interface DonationDiscoveryItemDto {
  id: string;
  category: string;
  titleAr: string;
  descriptionAr: string;
  brand: string | null;
  colorAr: string;
  sizeLabel: string;
  sizeType: string;
  condition: ConditionGrade;
  noKnownDefects: boolean;
  defects: DefectCode[];
  defectDetails: string | null;
  measurements: Partial<Record<MeasurementKey, number>>;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  itemPriceAgorot: 0;
  platformCommissionAgorot: 0;
  quotedDeliveryFeeAgorot: number;
  donorAlias: string;
  isOwnListing: boolean;
  expiresAt: string;
  createdAt: string;
  photos: DonationPhotoDto[];
  myRequest: {
    id: string;
    status: DonationRequestStatus;
    fulfillmentMethod: DonationFulfillmentMethod;
    deliveryFeeAgorot: number;
    createdAt: string;
  } | null;
}

export interface DonorIncomingRequestDto {
  id: string;
  listingId: string;
  requesterAlias: string;
  requesterArea: string;
  status: DonationRequestStatus;
  fulfillmentMethod: DonationFulfillmentMethod;
  deliveryFeeAgorot: number;
  deliveryArea: string | null;
  noteAr: string | null;
  donorNoteAr: string | null;
  handoverNoteAr: string | null;
  reservedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface DonorOwnListingDto {
  id: string;
  category: string;
  titleAr: string;
  sizeLabel: string;
  colorAr: string;
  condition: ConditionGrade;
  area: string;
  moderationStatus: string;
  fulfillmentOptions: FulfillmentOption[];
  expiresAt: string;
  createdAt: string;
  thumbUrl: string | null;
  reservationState: 'pending_review' | 'open' | 'reserved' | 'completed' | 'closed';
  requests: DonorIncomingRequestDto[];
}

export interface RequesterOwnRequestDto {
  id: string;
  listingId: string;
  listingTitleAr: string;
  listingCategory: string;
  listingSizeLabel: string;
  listingColorAr: string;
  listingArea: string;
  listingThumbUrl: string | null;
  donorAlias: string;
  status: DonationRequestStatus;
  fulfillmentMethod: DonationFulfillmentMethod;
  itemPriceAgorot: 0;
  platformCommissionAgorot: 0;
  deliveryFeeAgorot: number;
  deliveryArea: string | null;
  deliveryLandmark?: string | null;
  deliveryPhone?: string | null;
  noteAr: string | null;
  donorNoteAr: string | null;
  handoverNoteAr: string | null;
  reservedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export function fetchDonationListings(params: { q?: string; category?: string } = {}) {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.category?.trim()) qs.set('category', params.category.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<{ items: DonationDiscoveryItemDto[] }>(
    `/api/donations/listings${suffix}`,
  );
}

export function fetchDonationListingDetail(listingId: string) {
  return apiFetch<{ item: DonationDiscoveryItemDto }>(
    `/api/donations/listings/${encodeURIComponent(listingId)}`,
  );
}

export function fetchMyDonationActivity() {
  return apiFetch<{
    myDonationListings: DonorOwnListingDto[];
    myRequests: RequesterOwnRequestDto[];
  }>('/api/donations/mine');
}

export function createDonationRequestApi(
  listingId: string,
  payload: {
    fulfillmentMethod: DonationFulfillmentMethod;
    deliveryArea?: string;
    deliveryLandmark?: string;
    deliveryPhone?: string;
    noteAr?: string;
  },
) {
  return apiFetch<{ request: { id: string; status: DonationRequestStatus } }>(
    `/api/donations/listings/${encodeURIComponent(listingId)}/requests`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function selectDonationRecipientApi(requestId: string, donorNoteAr?: string) {
  return apiFetch<{ request: { id: string; status: 'selected' } }>(
    `/api/donations/requests/${encodeURIComponent(requestId)}/select`,
    { method: 'POST', body: JSON.stringify({ donorNoteAr }) },
  );
}

export function declineDonationRequestApi(requestId: string) {
  return apiFetch<{ requestId: string; status: 'declined' }>(
    `/api/donations/requests/${encodeURIComponent(requestId)}/decline`,
    { method: 'POST' },
  );
}

export function releaseDonationReservationApi(requestId: string) {
  return apiFetch<{ requestId: string; status: 'released' }>(
    `/api/donations/requests/${encodeURIComponent(requestId)}/release`,
    { method: 'POST' },
  );
}

export function cancelDonationRequestApi(requestId: string) {
  return apiFetch<{ requestId: string; status: 'cancelled' }>(
    `/api/donations/requests/${encodeURIComponent(requestId)}/cancel`,
    { method: 'POST' },
  );
}

export function completeDonationHandoverApi(requestId: string, handoverNoteAr?: string) {
  return apiFetch<{ request: { id: string; status: 'completed' } }>(
    `/api/donations/requests/${encodeURIComponent(requestId)}/complete`,
    { method: 'POST', body: JSON.stringify({ handoverNoteAr }) },
  );
}

export interface AdminDonationDeliveryItem {
  id: string;
  listingId: string;
  listingTitleAr: string;
  status: string;
  deliveryFeeAgorot: number;
  deliveryArea: string | null;
  deliveryLandmark: string | null;
  deliveryPhone: string | null;
  requesterAlias: string;
  donorAlias: string;
  reservedAt: string | null;
  completedAt: string | null;
}

export function fetchAdminDonationDeliveries() {
  return apiFetch<{ items: AdminDonationDeliveryItem[] }>('/api/admin/donations/deliveries');
}
