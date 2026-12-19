export const BLIND_REVIEW_WINDOW_DAYS = 7;
export const BLIND_REVIEW_WINDOW_MS = BLIND_REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export type ReviewerRole = 'buyer_to_seller' | 'seller_to_buyer';
export type ReviewVisibility = 'public_seller' | 'private_internal';
export type ReviewModerationStatus = 'published' | 'redacted' | 'removed';

export type BuyerReliabilityTag =
  | 'reliable_pickup'
  | 'punctual_communication'
  | 'late_pickup'
  | 'unjustified_refusal'
  | 'justified_return';

export type ReviewChallengeCategory =
  | 'inaccurate_claim'
  | 'contact_info'
  | 'abusive_language'
  | 'retaliatory'
  | 'other';

export type ReviewChallengeStatus = 'open' | 'upheld' | 'dismissed';
export type ReviewChallengeDecision = 'uphold_review' | 'hide_review' | 'redact_comment';

export const BUYER_RELIABILITY_LABELS_AR: Record<BuyerReliabilityTag, string> = {
  reliable_pickup: 'استلام موثوق وفي الموعد',
  punctual_communication: 'تواصل منضبط وواضح',
  late_pickup: 'تأخر في الاستلام',
  unjustified_refusal: 'رفض استلام غير مبرّر',
  justified_return: 'إرجاع مبرّر (لا يؤثر على الموثوقية)',
};

export const REVIEW_CHALLENGE_CATEGORY_LABELS_AR: Record<ReviewChallengeCategory, string> = {
  inaccurate_claim: 'ادعاء غير دقيق',
  contact_info: 'يحتوي على بيانات تواصل شخصية',
  abusive_language: 'ألفاظ مسيئة أو غير لائقة',
  retaliatory: 'تقييم انتقامي غير مرتبط بالطلب',
  other: 'سبب آخر',
};

export const REVIEW_CHALLENGE_STATUS_LABELS_AR: Record<ReviewChallengeStatus, string> = {
  open: 'قيد المراجعة الإدارية',
  upheld: 'تم قبول الاعتراض',
  dismissed: 'تم الإبقاء على التقييم',
};

export function computeReviewWindowExpiresAt(handedOverAtIso: string): string {
  const startMs = new Date(handedOverAtIso).getTime();
  return new Date(startMs + BLIND_REVIEW_WINDOW_MS).toISOString();
}

export function isReviewWindowOpen(handedOverAtIso: string, now: Date): boolean {
  const startMs = new Date(handedOverAtIso).getTime();
  const expiresMs = startMs + BLIND_REVIEW_WINDOW_MS;
  const nowMs = now.getTime();
  return nowMs >= startMs && nowMs <= expiresMs;
}

export interface BlindRevealState {
  isRevealed: boolean;
  revealReason: 'both_submitted' | 'window_closed' | 'hidden';
  revealedAtIso: string | null;
  windowExpiresAtIso: string;
}

/**
 * Q31 blind mutual review reveal rule:
 * Submissions stay hidden until BOTH buyer and seller submit, OR the 7-day window closes.
 */
export function evaluateBlindRevealState(input: {
  handedOverAtIso: string;
  buyerSubmittedAtIso: string | null;
  sellerSubmittedAtIso: string | null;
  now: Date;
}): BlindRevealState {
  const windowExpiresAtIso = computeReviewWindowExpiresAt(input.handedOverAtIso);
  const windowExpiresMs = new Date(windowExpiresAtIso).getTime();
  const nowMs = input.now.getTime();

  if (input.buyerSubmittedAtIso && input.sellerSubmittedAtIso) {
    const buyerMs = new Date(input.buyerSubmittedAtIso).getTime();
    const sellerMs = new Date(input.sellerSubmittedAtIso).getTime();
    const bothAtMs = Math.max(buyerMs, sellerMs);
    return {
      isRevealed: true,
      revealReason: 'both_submitted',
      revealedAtIso: new Date(Math.min(bothAtMs, windowExpiresMs)).toISOString(),
      windowExpiresAtIso,
    };
  }

  if (nowMs >= windowExpiresMs) {
    return {
      isRevealed: true,
      revealReason: 'window_closed',
      revealedAtIso: windowExpiresAtIso,
      windowExpiresAtIso,
    };
  }

  return {
    isRevealed: false,
    revealReason: 'hidden',
    revealedAtIso: null,
    windowExpiresAtIso,
  };
}

/**
 * Full, partial, custody, timestamp, or allocation-backed refunds all qualify
 * as refunded orders for buyer reliability protection.
 */
export function isOrderRefundedForReview(input: {
  paymentStatus: string;
  custodyStatus: string;
  refundedAt: string | null;
  hasRefundAllocations?: boolean;
}): boolean {
  return (
    input.paymentStatus === 'refunded' ||
    input.paymentStatus === 'partially_refunded' ||
    input.custodyStatus === 'refunded' ||
    Boolean(input.refundedAt) ||
    Boolean(input.hasRefundAllocations)
  );
}

/**
 * Legitimate returns / refunded orders never penalize buyer reliability.
 */
export function doesTagPenalizeBuyerReliability(
  tag: BuyerReliabilityTag | null | undefined,
  orderWasRefunded: boolean,
): boolean {
  if (orderWasRefunded) return false;
  if (!tag || tag === 'justified_return' || tag === 'reliable_pickup' || tag === 'punctual_communication') {
    return false;
  }
  return tag === 'late_pickup' || tag === 'unjustified_refusal';
}

export interface SellerRatingSummary {
  reviewCount: number;
  averageOverall: number;
  averageAccuracy: number;
  averageCondition: number;
  averageCommunication: number;
  averagePreparation: number;
}

export interface SellerRatingInput {
  overallRating: number;
  accuracyRating: number | null;
  conditionRating: number | null;
  communicationRating: number | null;
  preparationRating: number | null;
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeSellerRatingSummary(reviews: SellerRatingInput[]): SellerRatingSummary {
  if (reviews.length === 0) {
    return {
      reviewCount: 0,
      averageOverall: 0,
      averageAccuracy: 0,
      averageCondition: 0,
      averageCommunication: 0,
      averagePreparation: 0,
    };
  }

  const avg = (values: number[]): number => {
    if (values.length === 0) return 0;
    const sum = values.reduce((acc, v) => acc + v, 0);
    return roundTwoDecimals(sum / values.length);
  };

  return {
    reviewCount: reviews.length,
    averageOverall: avg(reviews.map((r) => r.overallRating)),
    averageAccuracy: avg(reviews.map((r) => r.accuracyRating ?? r.overallRating)),
    averageCondition: avg(reviews.map((r) => r.conditionRating ?? r.overallRating)),
    averageCommunication: avg(reviews.map((r) => r.communicationRating ?? r.overallRating)),
    averagePreparation: avg(reviews.map((r) => r.preparationRating ?? r.overallRating)),
  };
}
