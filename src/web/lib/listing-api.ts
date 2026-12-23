import type { ConditionGrade, DefectCode, FulfillmentOption, MeasurementKey } from '@domain/listings/rules';
import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';
import { apiFetch } from '@web/lib/http';

export interface ListingPhotoDto {
  id: string;
  displayUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export interface ListingVariantDto {
  id: string;
  sizeLabel: string;
  colorAr: string;
  physicalStock: number;
  activeReservedQty: number;
  availableStock: number;
  variantPriceAgorot: number | null;
  isInspectionReserved: boolean;
  isInspected?: boolean;
}

export interface ListingItemDto {
  id: string;
  sellerChannel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
  category: string;
  titleAr: string;
  descriptionAr: string;
  brand: string | null;
  colorAr: string;
  sizeLabel: string;
  sizeType: string;
  condition: ConditionGrade;
  isSealed: boolean;
  noKnownDefects: boolean;
  defects: DefectCode[];
  defectDetails: string | null;
  measurements: Partial<Record<MeasurementKey, number>>;
  priceAgorot: number;
  regularPriceAgorot: number | null;
  discountPct: number | null;
  isNegotiable: boolean;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  moderationStatus: 'pending_review' | 'active' | 'rejected' | 'archived';
  isInspected: boolean;
  hasCatalogPhoto: boolean;
  expiresAt: string;
  createdAt: string;
  photos: ListingPhotoDto[];
  variants?: ListingVariantDto[];
  seller: {
    id: string;
    displayName: string;
    area: string;
    sellerChannel: SellerChannel;
    isVerifiedMerchant: boolean;
    completedSalesCount: number;
    activeListingsCount: number;
  };
}

export interface SellerOwnListingDto {
  id: string;
  sellerChannel: SellerChannel;
  editorMode: 'simple' | 'advanced';
  listingType: ListingType;
  serviceMode: ServiceMode;
  category: string;
  titleAr: string;
  priceAgorot: number;
  regularPriceAgorot: number | null;
  discountPct: number | null;
  feeRateBps: number;
  expectedFeeAgorot: number;
  expectedProceedsAgorot: number;
  privateMinPriceAgorot: number | null;
  moderationStatus: 'pending_review' | 'active' | 'rejected' | 'archived';
  archiveReason?: string | null;
  managedIntakeAt?: string | null;
  moderationNote: string | null;
  isInspected: boolean;
  expiresAt: string;
  createdAt: string;
  thumbUrl: string | null;
  variants?: Array<{
    id: string;
    sizeLabel: string;
    colorAr: string;
    physicalStock: number;
    activeReservedQty: number;
    availableStock: number;
    variantPriceAgorot: number | null;
    isInspected?: boolean;
  }>;
}

export function fetchListingById(id: string) {
  return apiFetch<{ listing: ListingItemDto }>(`/api/listings/${encodeURIComponent(id)}`);
}

export function uploadGarmentPhoto(file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiFetch<{
    photoId: string;
    displayUrl: string;
    thumbUrl: string;
    width: number;
    height: number;
  }>('/api/uploads/garment-photo', {
    method: 'POST',
    body: form,
  });
}

export function createListing(payload: Record<string, unknown>) {
  return apiFetch<{
    listing: ListingItemDto;
    moderationStatus: string;
    pricingSummary: {
      feeRateBps: number;
      feeAgorot: number;
      expectedProceedsAgorot: number;
      discountPct: number | null;
      expiryDays: number;
    };
  }>('/api/seller/listings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMyListings() {
  return apiFetch<{ items: SellerOwnListingDto[] }>('/api/seller/listings');
}

/** Edits a seller's own listing (PATCH: only the fields sent change). */
export function updateSellerListing(listingId: string, payload: Record<string, unknown>) {
  return apiFetch<{ listing: SellerOwnListingDto }>(`/api/seller/listings/${encodeURIComponent(listingId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

/** Withdraws a seller's own listing from the catalogue. */
export function archiveSellerListing(listingId: string) {
  return apiFetch<{ ok: boolean; moderationStatus: 'archived' }>(
    `/api/seller/listings/${encodeURIComponent(listingId)}/archive`,
    { method: 'POST' },
  );
}

export function reportListing(listingId: string, payload: { reason: string; details: string }) {
  return apiFetch<{ reportId: string }>(`/api/listings/${encodeURIComponent(listingId)}/report`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function recordOutsideSale(variantId: string, quantity = 1) {
  return apiFetch<{ variantId: string; physicalStock: number; availableStock: number }>(
    `/api/seller/variants/${encodeURIComponent(variantId)}/outside-sale`,
    { method: 'POST', body: JSON.stringify({ quantity }) },
  );
}

export function renewListing(listingId: string, confirmStockAvailable: boolean) {
  return apiFetch<{ expiresAt: string; moderationStatus: string }>(
    `/api/seller/listings/${encodeURIComponent(listingId)}/renew`,
    { method: 'POST', body: JSON.stringify({ confirmStockAvailable }) },
  );
}
