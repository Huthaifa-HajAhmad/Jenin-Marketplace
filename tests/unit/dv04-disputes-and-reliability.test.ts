import { describe, expect, it } from 'vitest';
import {
  DISPUTE_RESPONSE_WINDOW_HOURS,
  MAX_DISPUTE_APPEALS,
  RELIABILITY_WINDOW_DAYS,
  canAdjudicateDispute,
  canSubmitAppeal,
  computeBuyerReliabilitySummary,
  computeDisputeResponseDueAt,
  describeReturnEligibilityAr,
  isRefundRemedy,
  shouldCountAgainstBuyerReliability,
} from '../../src/domain/disputes/rules';

describe('DV-04B Domain Rules: 48h Disputes, Remedies, Appeals & Private Buyer Reliability', () => {
  it('computes the 48-hour counterparty response deadline from complaint intake', () => {
    expect(DISPUTE_RESPONSE_WINDOW_HOURS).toBe(48);
    const openedAt = '2026-12-01T10:00:00.000Z';
    expect(computeDisputeResponseDueAt(openedAt)).toBe('2026-12-03T10:00:00.000Z');
  });

  it('distinguishes refund remedies (which must keep settlement holds) from non-refund remedies', () => {
    expect(isRefundRemedy('full_refund')).toBe(true);
    expect(isRefundRemedy('partial_refund')).toBe(true);
    expect(isRefundRemedy('return_and_refund')).toBe(true);
    expect(isRefundRemedy('dismissed')).toBe(false);
    expect(isRefundRemedy('exchange')).toBe(false);
    expect(isRefundRemedy('compensation')).toBe(false);
  });

  it('enforces 48-hour response window before admin adjudication unless counterparty responded or staff explicitly overrides', () => {
    const dueAt = '2026-12-03T10:00:00.000Z';

    const beforeExpiry = canAdjudicateDispute({
      status: 'open_awaiting_response',
      responseDueAt: dueAt,
      nowIso: '2026-12-02T12:00:00.000Z',
    });
    expect(beforeExpiry.ok).toBe(false);

    const afterExpiry = canAdjudicateDispute({
      status: 'open_awaiting_response',
      responseDueAt: dueAt,
      nowIso: '2026-12-03T10:00:01.000Z',
    });
    expect(afterExpiry.ok).toBe(true);

    const afterCounterpartyResponse = canAdjudicateDispute({
      status: 'responded_under_review',
      responseDueAt: dueAt,
      nowIso: '2026-12-01T15:00:00.000Z',
    });
    expect(afterCounterpartyResponse.ok).toBe(true);

    const explicitOverride = canAdjudicateDispute({
      status: 'open_awaiting_response',
      responseDueAt: dueAt,
      nowIso: '2026-12-01T15:00:00.000Z',
      overrideResponseWindow: true,
    });
    expect(explicitOverride.ok).toBe(true);
  });

  it('allows at most one bounded appeal after admin decision and rejects a second appeal', () => {
    expect(MAX_DISPUTE_APPEALS).toBe(1);
    expect(canSubmitAppeal({ status: 'decided', appealCount: 0 }).ok).toBe(true);
    expect(canSubmitAppeal({ status: 'decided', appealCount: 1 }).ok).toBe(false);
    expect(canSubmitAppeal({ status: 'final_closed', appealCount: 1 }).ok).toBe(false);
    expect(canSubmitAppeal({ status: 'open_awaiting_response', appealCount: 0 }).ok).toBe(false);
  });

  it('never penalizes justified refusals or emergency exceptions in buyer reliability (MVP Check #8)', () => {
    expect(shouldCountAgainstBuyerReliability('justified_refusal')).toBe(false);
    expect(shouldCountAgainstBuyerReliability('emergency_exception')).toBe(false);
    expect(shouldCountAgainstBuyerReliability('unjustified_refusal')).toBe(true);
    expect(shouldCountAgainstBuyerReliability('no_show')).toBe(true);

    const summary = computeBuyerReliabilitySummary(
      [
        {
          eventType: 'justified_refusal',
          countsAgainstReliability: false,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        {
          eventType: 'justified_refusal',
          countsAgainstReliability: false,
          createdAt: '2026-12-05T10:00:00.000Z',
        },
        {
          eventType: 'emergency_exception',
          countsAgainstReliability: false,
          createdAt: '2026-12-10T10:00:00.000Z',
        },
      ],
      '2026-12-15T10:00:00.000Z',
    );

    expect(summary.tier).toBe('normal');
    expect(summary.unjustifiedCount90d).toBe(0);
    expect(summary.justifiedCount90d).toBe(2);
    expect(summary.requiresDeliveryPrepayment).toBe(false);
    expect(summary.codRestricted).toBe(false);
    expect(summary.shopPickupAllowed).toBe(true);
  });

  it('escalates unjustified refusals/no-shows over the rolling 90-day window and expires old incidents', () => {
    expect(RELIABILITY_WINDOW_DAYS).toBe(90);
    const nowIso = '2026-12-18T12:00:00.000Z';

    // Old incident (>90 days ago) should not count
    const oldOnly = computeBuyerReliabilitySummary(
      [
        {
          eventType: 'unjustified_refusal',
          countsAgainstReliability: true,
          createdAt: '2026-08-01T10:00:00.000Z',
        },
      ],
      nowIso,
    );
    expect(oldOnly.tier).toBe('normal');
    expect(oldOnly.unjustifiedCount90d).toBe(0);

    // 1 -> warning, 2 -> delivery_prepayment, 3 -> cod_restricted, 4 -> manual_review
    const mk = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        eventType: (i % 2 === 0 ? 'unjustified_refusal' : 'no_show') as 'unjustified_refusal' | 'no_show',
        countsAgainstReliability: true,
        createdAt: `2026-12-0${i + 1}T10:00:00.000Z`,
      }));

    expect(computeBuyerReliabilitySummary(mk(1), nowIso).tier).toBe('warning');

    const two = computeBuyerReliabilitySummary(mk(2), nowIso);
    expect(two.tier).toBe('delivery_prepayment');
    expect(two.requiresDeliveryPrepayment).toBe(true);
    expect(two.codRestricted).toBe(false);

    const three = computeBuyerReliabilitySummary(mk(3), nowIso);
    expect(three.tier).toBe('cod_restricted');
    expect(three.requiresDeliveryPrepayment).toBe(true);
    expect(three.codRestricted).toBe(true);
    expect(three.shopPickupAllowed).toBe(true);

    const four = computeBuyerReliabilitySummary(mk(4), nowIso);
    expect(four.tier).toBe('manual_review');
    expect(four.requiresDeliveryPrepayment).toBe(true);
    expect(four.codRestricted).toBe(true);
  });

  it('explains return eligibility clearly for seller misdescription vs voluntary fit returns', () => {
    const defectMsg = describeReturnEligibilityAr({
      sellerChannel: 'personal',
      reason: 'undisclosed_defect',
    });
    expect(defectMsg).toContain('البائع');

    const merchantFit = describeReturnEligibilityAr({
      sellerChannel: 'merchant',
      reason: 'fit_or_change_of_mind',
    });
    expect(merchantFit).toContain('48 ساعة');

    const personalFit = describeReturnEligibilityAr({
      sellerChannel: 'personal',
      reason: 'fit_or_change_of_mind',
    });
    expect(personalFit).toContain('موافقة البائع');
  });
});
