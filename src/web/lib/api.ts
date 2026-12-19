import type { ConditionGrade, DefectCode, FulfillmentOption, MeasurementKey } from '@domain/listings/rules';
import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';

export interface AuthUser {
  id: string;
  aliasName: string;
  area: string;
  role: 'user' | 'staff' | 'admin';
  phoneMasked: string;
  phoneVerified: boolean;
  isAdultConfirmed: boolean;
  isApprovedMerchant: boolean;
  merchantApplicationStatus: 'none' | 'pending' | 'approved' | 'rejected';
  shopName: string | null;
  isFlagged: boolean;
}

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

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطأ غير متوقع (${res.status})`);
  }
  return data;
}

export function fetchMe() {
  return apiFetch<{ user: AuthUser | null }>('/api/auth/me');
}

export function requestOtp(phone: string) {
  return apiFetch<{
    phoneE164: string;
    maskedDestination: string;
    provider: string;
    expiresAt: string;
    devCode?: string;
  }>('/api/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export function verifyOtp(payload: {
  phone: string;
  code: string;
  aliasName?: string;
  area?: string;
  isAdultConfirmed: boolean;
}) {
  return apiFetch<{ user: AuthUser }>('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteAccount() {
  return apiFetch<{ ok: boolean }>('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ confirm: true }) });
}

export function logout() {
  return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function submitMerchantApplication(payload: {
  shopName: string;
  area: string;
  proofNote: string;
}) {
  return apiFetch<{ status: string }>('/api/auth/merchant-application', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchListings(params: {
  q?: string;
  category?: string;
  sellerChannel?: string;
  listingType?: string;
  condition?: string;
  area?: string;
  minPrice?: string;
  maxPrice?: string;
  inspectedOnly?: boolean;
  negotiableOnly?: boolean;
}) {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set('q', params.q.trim());
  if (params.category && params.category !== 'all') sp.set('category', params.category);
  if (params.sellerChannel && params.sellerChannel !== 'all') {
    sp.set('sellerChannel', params.sellerChannel);
  }
  if (params.listingType && params.listingType !== 'all') sp.set('listingType', params.listingType);
  if (params.condition && params.condition !== 'all') sp.set('condition', params.condition);
  if (params.area?.trim()) sp.set('area', params.area.trim());
  if (params.minPrice?.trim()) sp.set('minPrice', params.minPrice.trim());
  if (params.maxPrice?.trim()) sp.set('maxPrice', params.maxPrice.trim());
  if (params.inspectedOnly) sp.set('inspectedOnly', 'true');
  if (params.negotiableOnly) sp.set('negotiableOnly', 'true');
  const qs = sp.toString();
  return apiFetch<{ items: ListingItemDto[]; total: number }>(`/api/listings${qs ? `?${qs}` : ''}`);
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

export function reportListing(listingId: string, payload: { reason: string; details: string }) {
  return apiFetch<{ reportId: string }>(`/api/listings/${encodeURIComponent(listingId)}/report`, {
    method: 'POST',
    body: JSON.stringify(payload),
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
  payload?: { estimatedValueAgorot?: number; note?: string },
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

export function decideMerchant(userId: string, decision: 'approve' | 'reject') {
  return apiFetch<{ isApprovedMerchant: boolean }>(
    `/api/admin/merchants/${encodeURIComponent(userId)}/decision`,
    { method: 'POST', body: JSON.stringify({ decision }) },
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

// --- DV-02 API helpers ---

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
  payload: { actualCollectedAgorot: number; custodian: 'shop' | 'courier' },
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

export function sendMessage(
  listingId: string,
  payload: { threadId?: string; kind: 'structured' | 'text'; bodyAr: string },
) {
  return apiFetch<{
    threadId: string;
    message: { id: string; bodyAr: string; createdAt: string };
  }>(`/api/listings/${encodeURIComponent(listingId)}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchThreads() {
  return apiFetch<{
    items: Array<{
      id: string;
      listingId: string;
      listingTitle: string;
      buyerId: string;
      sellerId: string;
      updatedAt: string;
    }>;
  }>('/api/threads');
}

export function fetchThreadMessages(threadId: string) {
  return apiFetch<{
    thread: { id: string; listingId: string; buyerId: string; sellerId: string };
    messages: Array<{
      id: string;
      senderId: string;
      senderAlias: string;
      kind: string;
      bodyAr: string;
      createdAt: string;
    }>;
  }>(`/api/threads/${encodeURIComponent(threadId)}/messages`);
}

export function createOffer(listingId: string, payload: { variantId: string; offeredPriceAgorot: number }) {
  return apiFetch<{ offer: { id: string; status: string }; noteAr: string }>(
    `/api/listings/${encodeURIComponent(listingId)}/offers`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export interface OfferDto {
  id: string;
  listingId: string;
  listingTitle: string;
  variantId: string;
  sizeLabel: string;
  buyerId: string;
  sellerId: string;
  offeredPriceAgorot: number;
  counterPriceAgorot: number | null;
  agreedPriceAgorot: number | null;
  turn: 'seller' | 'buyer';
  status: 'pending' | 'countered' | 'accepted' | 'rejected' | 'expired';
  expiresAt: string;
  acceptedCheckoutExpiresAt: string | null;
}

export function fetchOffersMine() {
  return apiFetch<{ items: OfferDto[] }>('/api/offers/mine');
}

export function respondOffer(
  offerId: string,
  payload: { action: 'accept' | 'reject' | 'counter'; counterPriceAgorot?: number },
) {
  return apiFetch<{ offer: OfferDto }>(`/api/offers/${encodeURIComponent(offerId)}/respond`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface CartSellerGroup {
  sellerId: string;
  sellerDisplayName: string;
  sellerChannel: SellerChannel;
  serviceMode?: ServiceMode;
  items: Array<{
    cartItemId: string;
    listingId: string;
    variantId: string;
    titleAr: string;
    sizeLabel: string;
    colorAr: string;
    quantity: number;
    unitPriceAgorot: number;
    availableStock: number;
    offerId: string | null;
  }>;
}

export function fetchCart() {
  return apiFetch<{ groups: CartSellerGroup[]; defaultParcelDeliveryFeeAgorot?: number }>('/api/cart');
}

export function addToCart(payload: { listingId: string; variantId: string; quantity?: number; offerId?: string }) {
  return apiFetch<{ cartItemId: string }>('/api/cart/items', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function removeCartItem(cartItemId: string) {
  return apiFetch<{ ok: boolean }>(`/api/cart/items/${encodeURIComponent(cartItemId)}`, {
    method: 'DELETE',
  });
}

export function startCheckout(payload: {
  fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
  items?: Array<{ listingId: string; variantId: string; quantity: number; offerId?: string }>;
}) {
  return apiFetch<{
    checkoutSessionId: string;
    expiresAt: string;
    items: Array<{ listingId: string; titleAr: string; quantity: number; unitPriceAgorot: number }>;
  }>('/api/checkout/start', { method: 'POST', body: JSON.stringify(payload) });
}

export function submitCheckout(checkoutSessionId: string) {
  return apiFetch<{
    checkoutGroupId: string;
    orders: OrderDto[];
  }>(`/api/checkout/${encodeURIComponent(checkoutSessionId)}/submit`, { method: 'POST' });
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
  confirmByAt: string;
  readyByAt: string;
  createdAt: string;
  items: Array<{
    id: string;
    titleArSnapshot: string;
    sizeLabel: string;
    colorAr: string;
    quantity: number;
    unitPriceAgorot: number;
    lineTotalAgorot: number;
  }>;
}

export function fetchBuyerOrders() {
  return apiFetch<{ items: OrderDto[] }>('/api/orders/buyer');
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

export interface SellerStatementResponse {
  payoutMethod: 'cash_shop' | 'bank_transfer';
  bankTransferFeeAgorot: number;
  disclosedBankTransferFeeAgorot?: number;
  summary: {
    cutoffIso: string;
    grossRecordedAgorot: number;
    refundedAgorot: number;
    pendingEligibilityAgorot: number;
    disputedHeldAgorot: number;
    eligibleSalesGrossAgorot: number;
    commissionNetAgorot: number;
    inspectionDeductionsAgorot: number;
    inboundDeductionsAgorot: number;
    alreadyPaidOutAgorot: number;
    rawEligibleNetAgorot: number;
    eligiblePayableAgorot: number;
    recoverableFromSellerAgorot?: number;
    reconciliationDiffAgorot: number;
  };
  nextPayout: {
    id: string;
    netDisbursedAgorot: number;
    payableAgorot: number;
    transferFeeAgorot: number;
    payoutMethod: string;
    status: string;
    createdAt: string;
  } | null;
  payouts: Array<{
    id: string;
    payoutMethod: 'cash_shop' | 'bank_transfer';
    payableAgorot: number;
    transferFeeAgorot: number;
    netDisbursedAgorot: number;
    status: 'ready' | 'paid' | 'invalidated';
    invalidationReason?: string | null;
    payoutReceiptRef: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
  entries: Array<{
    id: string;
    orderId: string | null;
    entryType: string;
    amountAgorot: number;
    eligibleAt: string;
    descriptionAr: string;
    createdAt: string;
  }>;
}

export function fetchSellerStatement() {
  return apiFetch<SellerStatementResponse>('/api/seller/statement');
}

export function updatePayoutMethod(payload: {
  payoutMethod: 'cash_shop' | 'bank_transfer';
  bankTransferFeeAgorot?: number;
}) {
  return apiFetch<{
    payoutMethod: string;
    bankTransferFeeAgorot: number;
    disclosedBankTransferFeeAgorot: number;
  }>('/api/seller/payout-method', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminOrders() {
  return apiFetch<{
    items: Array<
      OrderDto & {
        custodyStatus: string;
        isDisputed: boolean;
        disputeReason: string | null;
      }
    >;
  }>('/api/admin/orders');
}

export function markOrderArrivedAtHub(orderId: string) {
  return apiFetch<{ group: ConsolidationGroupDto }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/arrive-hub`,
    { method: 'POST' },
  );
}

export function completeOrderHandover(
  orderId: string,
  payload: {
    custodian: 'shop' | 'courier';
    actualCollectedAgorot: number;
    deliveryFeeAgorot: number;
  },
) {
  return apiFetch<{ receiptRef: string; sellerProceedsAgorot: number }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/handover`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function placeDisputeHold(orderId: string, reason: string) {
  return apiFetch<{ orderId: string; isDisputed: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/dispute-hold`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );
}

export function processFullRefund(orderId: string, reason: string) {
  return apiFetch<{ orderId: string; receiptRef: string }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/full-refund`,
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

export function markSettlementPaid(settlementId: string) {
  return apiFetch<{ settlementId: string; payoutReceiptRef: string }>(
    `/api/admin/settlements/${encodeURIComponent(settlementId)}/mark-paid`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}
