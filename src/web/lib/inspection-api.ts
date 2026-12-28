import { apiFetch } from '@web/lib/http';

export function requestInspection(listingId: string, variantId: string) {
  return apiFetch<{ inspection: { id: string; status: string } }>(
    `/api/listings/${encodeURIComponent(listingId)}/inspections/request`,
    { method: 'POST', body: JSON.stringify({ variantId }) },
  );
}

export interface InspectionRecordDto {
  id: string;
  listingId: string;
  variantId: string;
  listingTitle: string;
  thumbUrl?: string | null;
  fulfillmentOptions?: Array<'shop_pickup' | 'courier_delivery'>;
  sizeLabel: string;
  colorAr: string;
  status: string;
  feeAgorot: number;
  finding: 'match' | 'disclosed_flaw' | 'material_mismatch' | null;
  reportNotes: string | null;
  feePayer: 'requester' | 'seller' | null;
  feeCollectionStatus?: 'pending' | 'collected_cash' | 'deducted_seller_ledger' | 'waived';
  feeReceiptRef?: string | null;
  fulfillmentExpiresAt?: string | null;
  decisionExpiresAt: string | null;
  createdAt: string;
}

export function fetchBuyerInspections() {
  return apiFetch<{ items: InspectionRecordDto[] }>('/api/inspections/mine');
}

export function fetchSellerInspections() {
  return apiFetch<{ items: InspectionRecordDto[] }>('/api/seller/inspections');
}

export function fetchAdminInspections() {
  return apiFetch<{ items: InspectionRecordDto[] }>('/api/admin/inspections');
}

export function confirmInspection(inspectionId: string) {
  return apiFetch<{ inspection: InspectionRecordDto }>(
    `/api/seller/inspections/${encodeURIComponent(inspectionId)}/confirm`,
    { method: 'POST' },
  );
}

export function submitInspectionReport(
  inspectionId: string,
  payload: { finding: 'match' | 'disclosed_flaw' | 'material_mismatch'; reportNotes: string },
) {
  return apiFetch<{ inspection: InspectionRecordDto }>(
    `/api/admin/inspections/${encodeURIComponent(inspectionId)}/report`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function collectInspectionFee(
  inspectionId: string,
  payload: {
    receiptRef?: string;
    actualCollectedAgorot: number;
    custodian: 'shop' | 'courier';
    idempotencyKey?: string;
  },
) {
  return apiFetch<{ inspectionId: string; feeCollectionStatus: string; receiptRef: string }>(
    `/api/admin/inspections/${encodeURIComponent(inspectionId)}/collect-fee`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function decideInspection(
  inspectionId: string,
  payload: { action: 'proceed_to_checkout' | 'decline'; fulfillmentMethod?: 'shop_pickup' | 'hub_delivery' | 'direct_courier' },
) {
  return apiFetch<{ status: string; checkoutSessionId?: string; expiresAt?: string }>(
    `/api/inspections/${encodeURIComponent(inspectionId)}/decide`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}
