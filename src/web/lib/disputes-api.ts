import type {
  BuyerReliabilityEventType,
  BuyerReliabilityFaultSource,
  BuyerReliabilitySummary,
  DisputeReason,
  DisputeRemedy,
  DisputeResponseKind,
  DisputeStatus,
  RefundProcessingStatus,
} from '@domain/disputes/rules';
import type { SellerChannel } from '@domain/pricing/fees';
import type { DisputeEvidenceItem } from '@shared/contracts/disputes';
import { apiFetch } from '@web/lib/http';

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

/** The newest orders, and always the one a link points to. */
export function fetchAccessibleDisputeOrders(linkedOrderId: string | null) {
  const query = linkedOrderId ? `?orderId=${encodeURIComponent(linkedOrderId)}` : '';
  return apiFetch<{ items: AccessibleDisputeOrderDto[] }>(`/api/disputes/orders${query}`);
}

export function fetchMyDisputes(status?: string) {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}&scope=mine` : '?scope=mine';
  return apiFetch<{ items: DisputeCaseDto[] }>(`/api/disputes${qs}`);
}

export function fetchAdminDisputes(status?: string) {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return apiFetch<{ items: DisputeCaseDto[] }>(`/api/admin/disputes${qs}`);
}

export function fetchDisputeDetail(disputeId: string) {
  return apiFetch<DisputeDetailResponse>(`/api/disputes/${encodeURIComponent(disputeId)}`);
}

export function openDispute(payload: {
  orderId: string;
  reason: DisputeReason;
  requestedRemedy: DisputeRemedy;
  detailsAr: string;
  disputedAmountAgorot?: number;
  evidence?: DisputeEvidenceItem[];
}) {
  return apiFetch<{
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
  return apiFetch<{ responseId: string; status: DisputeStatus }>(
    `/api/disputes/${encodeURIComponent(disputeId)}/responses`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function acceptDisputeAgreement(
  disputeId: string,
  confirmationNoteAr?: string,
  responseId?: string,
) {
  return apiFetch<{
    disputeId: string;
    status: DisputeStatus;
    decidedRemedy: DisputeRemedy;
    refundProcessingStatus: RefundProcessingStatus;
  }>(`/api/disputes/${encodeURIComponent(disputeId)}/agreement/accept`, {
    method: 'POST',
    body: JSON.stringify({
      ...(confirmationNoteAr !== undefined ? { confirmationNoteAr } : {}),
      ...(responseId ? { responseId } : {}),
    }),
  });
}

export function submitDisputeAppeal(
  disputeId: string,
  payload: { reasonAr: string; evidence?: DisputeEvidenceItem[] },
) {
  return apiFetch<{ dispute: DisputeCaseDto }>(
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
  return apiFetch<{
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
  return apiFetch<{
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
  return apiFetch<{
    eventId: string;
    countsAgainstReliability: boolean;
    reliability: BuyerReliabilityViewDto;
  }>('/api/admin/reliability/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
