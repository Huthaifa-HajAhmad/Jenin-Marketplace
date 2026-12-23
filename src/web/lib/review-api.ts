import type {
  BuyerReliabilityTag,
  ReviewChallengeCategory,
  ReviewChallengeDecision,
  ReviewChallengeStatus,
  ReviewModerationStatus,
  SellerRatingSummary,
} from '@domain/reviews/rules';
import { apiFetch } from '@web/lib/http';

export interface MyReviewOrderDto {
  orderId: string;
  roleInOrder: 'buyer' | 'seller';
  buyerId?: string;
  buyerAlias: string;
  sellerId: string;
  sellerDisplayName: string;
  sellerChannel: 'personal' | 'merchant';
  subtotalAgorot: number;
  paymentStatus: string;
  handedOverAt: string;
  windowExpiresAt: string;
  windowOpen: boolean;
  itemsSummaryAr: string;
  revealState: {
    isRevealed: boolean;
    revealReason: 'both_submitted' | 'window_closed' | 'hidden';
    revealedAtIso: string | null;
    windowExpiresAtIso: string;
  };
  counterpartySubmitted?: boolean;
  myReview: {
    id: string;
    reviewerRole: 'buyer_to_seller' | 'seller_to_buyer';
    visibility: 'public_seller' | 'private_internal';
    overallRating: number;
    accuracyRating: number | null;
    conditionRating: number | null;
    communicationRating: number | null;
    preparationRating: number | null;
    commentAr: string | null;
    buyerReliabilityTag: BuyerReliabilityTag | null;
    subjectiveNoteAr: string | null;
    countsAgainstReliability: boolean;
    createdAt: string;
    revealedAt: string | null;
  } | null;
  publicSellerReview: {
    id: string;
    overallRating: number;
    accuracyRating: number | null;
    conditionRating: number | null;
    communicationRating: number | null;
    preparationRating: number | null;
    commentAr: string | null;
    moderationStatus: ReviewModerationStatus;
    createdAt: string;
    revealedAt: string | null;
    reply: { id: string; bodyAr: string; createdAt: string } | null;
    challenge: {
      id: string;
      category: ReviewChallengeCategory;
      reasonAr: string;
      status: ReviewChallengeStatus;
      resolutionDecision: ReviewChallengeDecision | null;
      createdAt: string;
      resolvedAt: string | null;
    } | null;
  } | null;
  canSubmitReview: boolean;
  canReply: boolean;
  canChallenge: boolean;
}

export interface PublicSellerReviewsResponse {
  seller: {
    id: string;
    displayName: string;
    area: string;
    isVerifiedMerchant: boolean;
    completedSalesCount: number;
  };
  summary: SellerRatingSummary;
  reviews: Array<{
    id: string;
    reviewerAlias: string;
    overallRating: number;
    accuracyRating: number | null;
    conditionRating: number | null;
    communicationRating: number | null;
    preparationRating: number | null;
    commentAr: string | null;
    moderationStatus: ReviewModerationStatus;
    createdAt: string;
    revealedAt: string;
    reply: { id: string; bodyAr: string; createdAt: string } | null;
  }>;
}

export interface PrivateBuyerFeedbackResponse {
  buyer: {
    id: string;
    aliasName: string;
    area: string;
  };
  documentedReliability: {
    totalReviews: number;
    reliablePickupCount: number;
    punctualCommunicationCount: number;
    latePickupCount: number;
    unjustifiedRefusalCount: number;
    justifiedReturnCount: number;
    penalizedIncidentCount: number;
    records: Array<{
      id: string;
      orderId: string;
      sellerAlias: string;
      buyerReliabilityTag: BuyerReliabilityTag | null;
      countsAgainstReliability: boolean;
      revealedAt: string;
      createdAt: string;
    }>;
  };
  subjectiveFeedback: Array<{
    id: string;
    orderId: string;
    sellerAlias: string;
    overallRating: number;
    subjectiveNoteAr: string | null;
    revealedAt: string;
    createdAt: string;
  }>;
}

export interface AdminReviewChallengeDto {
  id: string;
  reviewId: string;
  orderId: string;
  challengerId: string;
  challengerDisplayName: string;
  reviewerAlias: string;
  overallRating: number;
  commentAr: string | null;
  reviewModerationStatus: ReviewModerationStatus;
  category: ReviewChallengeCategory;
  reasonAr: string;
  status: ReviewChallengeStatus;
  resolutionDecision: ReviewChallengeDecision | null;
  resolutionNoteAr: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export function fetchMyReviewOrders() {
  return apiFetch<{ orders: MyReviewOrderDto[]; isStaff: boolean }>('/api/reviews/mine');
}

export function submitOrderReviewApi(
  orderId: string,
  payload: {
    overallRating: number;
    accuracyRating?: number;
    conditionRating?: number;
    communicationRating?: number;
    preparationRating?: number;
    commentAr?: string;
    buyerReliabilityTag?: BuyerReliabilityTag;
    subjectiveNoteAr?: string;
  },
) {
  return apiFetch<{ review: { id: string }; revealState: MyReviewOrderDto['revealState'] }>(
    `/api/orders/${encodeURIComponent(orderId)}/reviews`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

/** Public reviews of a seller; `channel` limits them to personal sales or shop deals. */
export function fetchPublicSellerReviews(sellerId: string, channel?: 'personal' | 'merchant') {
  const query = channel ? `?channel=${channel}` : '';
  return apiFetch<PublicSellerReviewsResponse>(
    `/api/sellers/${encodeURIComponent(sellerId)}/reviews${query}`,
  );
}

export const fetchSellerReviews = fetchPublicSellerReviews;

export function fetchPrivateBuyerFeedback(buyerId: string) {
  return apiFetch<PrivateBuyerFeedbackResponse>(
    `/api/reviews/buyer/${encodeURIComponent(buyerId)}/private`,
  );
}

export function postSellerReplyApi(reviewId: string, bodyAr: string) {
  return apiFetch<{ reply: { id: string; bodyAr: string } }>(
    `/api/reviews/${encodeURIComponent(reviewId)}/reply`,
    {
      method: 'POST',
      body: JSON.stringify({ bodyAr }),
    },
  );
}

export function createReviewChallengeApi(
  reviewId: string,
  payload: { category: ReviewChallengeCategory; reasonAr: string },
) {
  return apiFetch<{ challenge: { id: string; status: ReviewChallengeStatus } }>(
    `/api/reviews/${encodeURIComponent(reviewId)}/challenge`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function fetchAdminReviewChallenges() {
  return apiFetch<{ items: AdminReviewChallengeDto[] }>('/api/admin/reviews/challenges');
}

export function resolveAdminReviewChallengeApi(
  challengeId: string,
  payload: { decision: ReviewChallengeDecision; resolutionNoteAr: string },
) {
  return apiFetch<{ challenge: { id: string; status: ReviewChallengeStatus } }>(
    `/api/admin/reviews/challenges/${encodeURIComponent(challengeId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
