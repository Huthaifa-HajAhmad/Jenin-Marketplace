import { describe, expect, it } from 'vitest';
import {
  canTransitionDonationRequest,
  computeDonationFeeBreakdown,
  isActiveDonationReservation,
  isDonationListingAvailable,
  validateDonationFulfillmentChoice,
} from '../../src/domain/donations/rules';

describe('DV-05A Domain: Private donation rules', () => {
  it('computes ₪0 item price and 0% commission for free shop pickup and recipient-paid delivery', () => {
    const pickup = computeDonationFeeBreakdown('shop_pickup', 2000);
    expect(pickup).toEqual({
      itemPriceAgorot: 0,
      platformCommissionAgorot: 0,
      deliveryFeeAgorot: 0,
      recipientTotalAgorot: 0,
      deliveryPayer: 'none',
    });

    const delivery = computeDonationFeeBreakdown('recipient_paid_delivery', 2000);
    expect(delivery).toEqual({
      itemPriceAgorot: 0,
      platformCommissionAgorot: 0,
      deliveryFeeAgorot: 2000,
      recipientTotalAgorot: 2000,
      deliveryPayer: 'recipient',
    });
  });

  it('validates fulfillment choice against listing fulfillment options', () => {
    expect(validateDonationFulfillmentChoice('shop_pickup', ['shop_pickup']).ok).toBe(true);
    expect(validateDonationFulfillmentChoice('recipient_paid_delivery', ['shop_pickup']).ok).toBe(
      false,
    );
    expect(
      validateDonationFulfillmentChoice('recipient_paid_delivery', ['shop_pickup', 'courier_delivery'])
        .ok,
    ).toBe(true);
    expect(validateDonationFulfillmentChoice('shop_pickup', ['courier_delivery']).ok).toBe(false);
  });

  it('enforces donation request state transitions cleanly', () => {
    expect(canTransitionDonationRequest('pending', 'selected')).toBe(true);
    expect(canTransitionDonationRequest('pending', 'declined')).toBe(true);
    expect(canTransitionDonationRequest('pending', 'cancelled')).toBe(true);
    expect(canTransitionDonationRequest('pending', 'completed')).toBe(false);

    expect(canTransitionDonationRequest('selected', 'completed')).toBe(true);
    expect(canTransitionDonationRequest('selected', 'released')).toBe(true);
    expect(canTransitionDonationRequest('selected', 'cancelled')).toBe(true);
    expect(canTransitionDonationRequest('selected', 'declined')).toBe(false);

    expect(canTransitionDonationRequest('completed', 'released')).toBe(false);
    expect(canTransitionDonationRequest('declined', 'selected')).toBe(false);
    expect(canTransitionDonationRequest('cancelled', 'selected')).toBe(false);
  });

  it('evaluates listing availability and reservation exclusivity', () => {
    const now = new Date('2026-12-10T10:00:00.000Z');
    const baseListing = {
      listingType: 'donation' as const,
      moderationStatus: 'active' as const,
      expiresAt: '2026-12-25T10:00:00.000Z',
    };

    expect(isDonationListingAvailable(baseListing, false, now)).toEqual({ ok: true });
    expect(isDonationListingAvailable(baseListing, true, now).ok).toBe(false);
    expect(
      isDonationListingAvailable({ ...baseListing, listingType: 'sale' }, false, now).ok,
    ).toBe(false);
    expect(
      isDonationListingAvailable({ ...baseListing, moderationStatus: 'archived' }, false, now).ok,
    ).toBe(false);
    expect(
      isDonationListingAvailable(
        { ...baseListing, expiresAt: '2026-12-09T10:00:00.000Z' },
        false,
        now,
      ).ok,
    ).toBe(false);

    expect(isActiveDonationReservation('selected')).toBe(true);
    expect(isActiveDonationReservation('completed')).toBe(true);
    expect(isActiveDonationReservation('pending')).toBe(false);
    expect(isActiveDonationReservation('released')).toBe(false);
  });
});
