import { describe, expect, it } from 'vitest';
import {
  BLIND_REVIEW_WINDOW_DAYS,
  computeReviewWindowExpiresAt,
  computeSellerRatingSummary,
  doesTagPenalizeBuyerReliability,
  evaluateBlindRevealState,
  isOrderRefundedForReview,
  isReviewWindowOpen,
} from '../../src/domain/reviews/rules';

describe('DV-04C Unit: Blind Mutual Review Domain Rules', () => {
  const handedOverAt = '2026-12-01T10:00:00.000Z';

  it('computes a 7-day blind review window from order handover', () => {
    expect(BLIND_REVIEW_WINDOW_DAYS).toBe(7);
    const expiresAt = computeReviewWindowExpiresAt(handedOverAt);
    expect(expiresAt).toBe('2026-12-08T10:00:00.000Z');
    expect(isReviewWindowOpen(handedOverAt, new Date('2026-12-05T10:00:00.000Z'))).toBe(true);
    expect(isReviewWindowOpen(handedOverAt, new Date('2026-12-08T10:00:00.000Z'))).toBe(true);
    expect(isReviewWindowOpen(handedOverAt, new Date('2026-12-08T10:00:01.000Z'))).toBe(false);
  });

  it('keeps single-sided submissions hidden until both respond or 7 days elapse', () => {
    const day2 = new Date('2026-12-03T10:00:00.000Z');
    const hidden = evaluateBlindRevealState({
      handedOverAtIso: handedOverAt,
      buyerSubmittedAtIso: '2026-12-02T12:00:00.000Z',
      sellerSubmittedAtIso: null,
      now: day2,
    });
    expect(hidden.isRevealed).toBe(false);
    expect(hidden.revealReason).toBe('hidden');
    expect(hidden.revealedAtIso).toBeNull();

    const mutualReveal = evaluateBlindRevealState({
      handedOverAtIso: handedOverAt,
      buyerSubmittedAtIso: '2026-12-02T12:00:00.000Z',
      sellerSubmittedAtIso: '2026-12-03T09:00:00.000Z',
      now: day2,
    });
    expect(mutualReveal.isRevealed).toBe(true);
    expect(mutualReveal.revealReason).toBe('both_submitted');
    expect(mutualReveal.revealedAtIso).toBe('2026-12-03T09:00:00.000Z');

    const day8 = new Date('2026-12-09T00:00:00.000Z');
    const timeoutReveal = evaluateBlindRevealState({
      handedOverAtIso: handedOverAt,
      buyerSubmittedAtIso: '2026-12-02T12:00:00.000Z',
      sellerSubmittedAtIso: null,
      now: day8,
    });
    expect(timeoutReveal.isRevealed).toBe(true);
    expect(timeoutReveal.revealReason).toBe('window_closed');
    expect(timeoutReveal.revealedAtIso).toBe('2026-12-08T10:00:00.000Z');
  });

  it('never penalizes buyer reliability for legitimate returns or refunded orders', () => {
    expect(doesTagPenalizeBuyerReliability('justified_return', false)).toBe(false);
    expect(doesTagPenalizeBuyerReliability('reliable_pickup', false)).toBe(false);
    expect(doesTagPenalizeBuyerReliability('unjustified_refusal', false)).toBe(true);
    expect(doesTagPenalizeBuyerReliability('late_pickup', false)).toBe(true);
    expect(doesTagPenalizeBuyerReliability('unjustified_refusal', true)).toBe(false);
    expect(doesTagPenalizeBuyerReliability('late_pickup', true)).toBe(false);
  });

  it('detects full, partial, custody, timestamp, and allocation-backed refunds', () => {
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'collected',
        custodyStatus: 'released',
        refundedAt: null,
        hasRefundAllocations: false,
      }),
    ).toBe(false);
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'partially_refunded',
        custodyStatus: 'held',
        refundedAt: null,
        hasRefundAllocations: false,
      }),
    ).toBe(true);
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'refunded',
        custodyStatus: 'held',
        refundedAt: null,
        hasRefundAllocations: false,
      }),
    ).toBe(true);
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'collected',
        custodyStatus: 'refunded',
        refundedAt: null,
        hasRefundAllocations: false,
      }),
    ).toBe(true);
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'collected',
        custodyStatus: 'held',
        refundedAt: '2026-12-03T10:00:00.000Z',
        hasRefundAllocations: false,
      }),
    ).toBe(true);
    expect(
      isOrderRefundedForReview({
        paymentStatus: 'collected',
        custodyStatus: 'held',
        refundedAt: null,
        hasRefundAllocations: true,
      }),
    ).toBe(true);
  });

  it('computes seller 5-dimension public rating averages accurately', () => {
    const empty = computeSellerRatingSummary([]);
    expect(empty.reviewCount).toBe(0);
    expect(empty.averageOverall).toBe(0);

    const summary = computeSellerRatingSummary([
      {
        overallRating: 5,
        accuracyRating: 5,
        conditionRating: 4,
        communicationRating: 5,
        preparationRating: 5,
      },
      {
        overallRating: 4,
        accuracyRating: 4,
        conditionRating: 4,
        communicationRating: 3,
        preparationRating: 4,
      },
    ]);
    expect(summary.reviewCount).toBe(2);
    expect(summary.averageOverall).toBe(4.5);
    expect(summary.averageAccuracy).toBe(4.5);
    expect(summary.averageCondition).toBe(4);
    expect(summary.averageCommunication).toBe(4);
    expect(summary.averagePreparation).toBe(4.5);
  });
});
