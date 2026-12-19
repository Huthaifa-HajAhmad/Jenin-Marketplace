import {
  isRefundRemedy,
  type BuyerReliabilityEventType,
  type BuyerReliabilityFaultSource,
  type BuyerReliabilitySummary,
  type DisputeReason,
  type DisputeRemedy,
  type DisputeResponseKind,
  type DisputeStatus,
  type RefundProcessingStatus,
} from '@domain/disputes/rules';
import type { SellerChannel } from '@domain/pricing/fees';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import type { DisputeEvidenceItem } from '@shared/contracts/disputes';

export type ParsedDisputeAmountResult =
  | { ok: true; amountAgorot: number | undefined }
  | { ok: false; error: string };

/**
 * Parses a decimal shekel input for a dispute refund remedy using parseShekelsToAgorot.
 * Rejects empty or invalid partial_refund amounts (never defaults to full) and rejects
 * any invalid non-empty amount input on refund remedies.
 */
export function parseDisputeRefundAmountInput(
  remedy: DisputeRemedy,
  rawInput: string,
): ParsedDisputeAmountResult {
  if (!isRefundRemedy(remedy)) {
    return { ok: true, amountAgorot: undefined };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    if (remedy === 'partial_refund') {
      return {
        ok: false,
        error: 'يرجى إدخال مبلغ الاسترداد الجزئي بالشيكل (لا يمكن تركه فارغاً).',
      };
    }
    return { ok: true, amountAgorot: undefined };
  }

  const agorot = parseShekelsToAgorot(trimmed);
  if (agorot === null || agorot <= 0) {
    return {
      ok: false,
      error: 'مبلغ الاسترداد غير صالح. أدخل رقماً موجباً بالشيكل (مثال: 45.5 أو ٤٥٫٥).',
    };
  }

  return { ok: true, amountAgorot: agorot };
}

async function disputeFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطأ غير متوقع (${res.status})`);
  }
  return data;
}

export interface AccessibleDisputeOrderDto {
  id: string;
  checkoutGroupId: string;
  buyerId?: string;
  buyerAlias: string;
  sellerId: string;
  sellerDisplayName: string;
  sellerChannel: SellerChannel;
  status: string;
  paymentStatus: string;
  custodyStatus: string;
  subtotalAgorot: number;
  deliveryFeeAgorot: number;
  returnPolicyCode: string;
  returnWindowHours: number;
  isDisputed: boolean;
  handedOverAt: string | null;
  createdAt: string;
  primaryTitleAr: string;
  itemCount: number;
  actorRole: 'buyer' | 'seller' | 'staff';
  activeDisputeId: string | null;
  canOpenDispute: boolean;
}

export interface DisputeCaseDto {
  id: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  buyerAlias?: string;
  sellerDisplayName?: string;
  primaryTitleAr?: string;
  openedById: string;
  openedByRole: 'buyer' | 'seller' | 'staff';
  reason: DisputeReason;
  requestedRemedy: DisputeRemedy;
  detailsAr: string;
  evidence: DisputeEvidenceItem[];
  disputedAmountAgorot: number;
  holdId: string | null;
  holdActive: boolean;
  status: DisputeStatus;
  responseDueAt: string;
  isResponseOverdue: boolean;
  respondedAt: string | null;
  decidedRemedy: DisputeRemedy | null;
  decidedRefundAgorot: number | null;
  decisionSummaryAr: string | null;
  decidedAt: string | null;
  refundProcessingStatus: RefundProcessingStatus;
  appealCount: number;
  canAppeal: boolean;
  appealedById: string | null;
  appealReasonAr: string | null;
  appealedAt: string | null;
  appealDecisionAr: string | null;
  appealDecidedAt: string | null;
  holdReleasedAt: string | null;
  returnGuidanceAr?: string;
  responseCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeResponseDto {
  id: string;
  disputeId: string;
  authorId: string;
  authorAlias: string;
  authorRole: 'buyer' | 'seller' | 'staff';
  kind: DisputeResponseKind;
  bodyAr: string;
  evidence: DisputeEvidenceItem[];
  proposedRemedy: DisputeRemedy | null;
  proposedAmountAgorot: number | null;
  createdAt: string;
}

export interface BuyerReliabilityViewDto {
  buyerId: string;
  isPrivate: true;
  summary: BuyerReliabilitySummary;
  events: Array<{
    id: string;
    orderId: string | null;
    disputeId: string | null;
    eventType: BuyerReliabilityEventType;
    faultSource: BuyerReliabilityFaultSource;
    countsAgainstReliability: boolean;
    notesAr: string;
    createdAt: string;
  }>;
}

export interface DisputeDetailResponse {
  dispute: DisputeCaseDto;
  order: {
    id: string;
    sellerChannel: SellerChannel;
    serviceMode: string;
    fulfillmentMethod: string;
    status: string;
    paymentStatus: string;
    custodyStatus: string;
    subtotalAgorot: number;
    deliveryFeeAgorot: number;
    returnPolicyCode: string;
    returnWindowHours: number;
    isDisputed: boolean;
    handedOverAt: string | null;
    items: Array<{
      id: string;
      titleArSnapshot: string;
      sizeLabel: string;
      colorAr: string;
      quantity: number;
      unitPriceAgorot: number;
      lineTotalAgorot: number;
    }>;
  } | null;
  activeHold: {
    id: string;
    amountAgorot: number;
    status: string;
    openedAt: string;
  } | null;
  responses: DisputeResponseDto[];
  buyerReliability?: BuyerReliabilityViewDto;
}

export function fetchAccessibleDisputeOrders() {
  return disputeFetch<{ items: AccessibleDisputeOrderDto[] }>('/api/disputes/orders');
}

export function fetchMyDisputes(status?: string) {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}&scope=mine` : '?scope=mine';
  return disputeFetch<{ items: DisputeCaseDto[] }>(`/api/disputes${qs}`);
}

export function fetchAdminDisputes(status?: string) {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return disputeFetch<{ items: DisputeCaseDto[] }>(`/api/admin/disputes${qs}`);
}

export function fetchDisputeDetail(disputeId: string) {
  return disputeFetch<DisputeDetailResponse>(`/api/disputes/${encodeURIComponent(disputeId)}`);
}

export function openDispute(payload: {
  orderId: string;
  reason: DisputeReason;
  requestedRemedy: DisputeRemedy;
  detailsAr: string;
  disputedAmountAgorot?: number;
  evidence?: DisputeEvidenceItem[];
}) {
  return disputeFetch<{
    dispute: DisputeCaseDto;
    holdPlaced: boolean;
    heldAmountAgorot: number;
    invalidatedBatches: number;
  }>('/api/disputes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function postDisputeResponse(
  disputeId: string,
  payload: {
    kind: DisputeResponseKind;
    bodyAr: string;
    evidence?: DisputeEvidenceItem[];
    proposedRemedy?: DisputeRemedy;
    proposedAmountAgorot?: number;
  },
) {
  return disputeFetch<{ responseId: string; status: DisputeStatus }>(
    `/api/disputes/${encodeURIComponent(disputeId)}/responses`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function acceptDisputeAgreement(disputeId: string, confirmationNoteAr?: string) {
  return disputeFetch<{
    disputeId: string;
    status: DisputeStatus;
    decidedRemedy: DisputeRemedy;
    refundProcessingStatus: RefundProcessingStatus;
  }>(`/api/disputes/${encodeURIComponent(disputeId)}/agreement/accept`, {
    method: 'POST',
    body: JSON.stringify({ confirmationNoteAr }),
  });
}

export function submitDisputeAppeal(
  disputeId: string,
  payload: { reasonAr: string; evidence?: DisputeEvidenceItem[] },
) {
  return disputeFetch<{ dispute: DisputeCaseDto }>(
    `/api/disputes/${encodeURIComponent(disputeId)}/appeal`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function decideDisputeAsStaff(
  disputeId: string,
  payload: {
    decidedRemedy: DisputeRemedy;
    decidedRefundAgorot?: number;
    decisionSummaryAr: string;
    overrideResponseWindow?: boolean;
  },
) {
  return disputeFetch<{
    dispute: DisputeCaseDto;
    holdKeptForRefund: boolean;
    holdReleased: boolean;
  }>(`/api/admin/disputes/${encodeURIComponent(disputeId)}/decide`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resolveAppealAsStaff(
  disputeId: string,
  payload: {
    outcome: 'upheld' | 'overturned' | 'modified';
    decidedRemedy: DisputeRemedy;
    decidedRefundAgorot?: number;
    appealDecisionAr: string;
  },
) {
  return disputeFetch<{
    dispute: DisputeCaseDto;
    holdKeptForRefund: boolean;
    holdReleased: boolean;
  }>(`/api/admin/disputes/${encodeURIComponent(disputeId)}/appeal-decision`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function recordBuyerReliabilityAsStaff(payload: {
  buyerId: string;
  orderId?: string;
  disputeId?: string;
  eventType: BuyerReliabilityEventType;
  faultSource: BuyerReliabilityFaultSource;
  notesAr: string;
}) {
  return disputeFetch<{
    eventId: string;
    countsAgainstReliability: boolean;
    reliability: BuyerReliabilityViewDto;
  }>('/api/admin/reliability/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdminOrderRefundResult {
  ok: true;
  orderId: string;
  receiptRef: string;
  paymentStatus: string;
  refundedAgorot: number;
  principalReversedAgorot: number;
  deliveryRefundAgorot: number;
  commissionReversedAgorot: number;
  remainingRefundableAgorot: number;
}

export function executeAdminFullRefund(
  orderId: string,
  payload: {
    reason: string;
    actualRefundedAgorot: number;
    idempotencyKey?: string;
  },
) {
  return disputeFetch<AdminOrderRefundResult>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/full-refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function executeAdminPartialRefund(
  orderId: string,
  payload: {
    reason: string;
    principalAgorot: number;
    deliveryRefundAgorot?: number;
    actualRefundedAgorot: number;
    releaseDisputeHold: boolean;
    idempotencyKey?: string;
  },
) {
  return disputeFetch<AdminOrderRefundResult>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/partial-refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
