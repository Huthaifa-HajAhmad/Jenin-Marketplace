/**
 * A characterization test: it records what the input contracts answer today (which field
 * is rejected and with which message), so a library upgrade cannot change it unnoticed.
 * The server sends these messages to users, including zod's built-in English ones.
 */
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { serverSettings } from '../../src/server/settings';
import * as api from '../../src/shared/contracts/api';
import * as disputes from '../../src/shared/contracts/disputes';
import * as profile from '../../src/shared/contracts/profile';

function answer(schema: z.ZodType, input: unknown) {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { data: parsed.data };
  return parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

const listing = {
  category: 'jackets', titleAr: 'سترة شتوية', descriptionAr: 'سترة دافئة بحالة جيدة', colorAr: 'أسود',
  sizeLabel: 'L', condition: 'good', noKnownDefects: true, priceAgorot: 5000,
  fulfillmentOptions: ['shop_pickup'], photoIds: ['p1'],
};
const otp = { phone: '0599123456', code: '١٢٣٤٥٦' };
const variant = { sizeLabel: 'L', colorAr: 'أسود', physicalStock: 1 };

const cases: Array<[string, z.ZodType, unknown[]]> = [
  ['request code', api.requestOtpSchema, [{ phone: '0599123456' }, {}, null, 'text', { phone: 5 }, { phone: '1' }, { phone: '1'.repeat(65) }]],
  ['verify code', api.verifyOtpSchema, [otp, {}, { ...otp, code: '12' }, { ...otp, code: 5 }, { ...otp, aliasName: ' a ', area: null, isAdultConfirmed: 'yes' }]],
  ['shop application', api.merchantApplicationSchema, [{}, { shopName: 'a', area: 'b', proofNote: 'c' }, { shopName: 'a'.repeat(61), area: 'a'.repeat(41), proofNote: 'a'.repeat(401) }]],
  ['new listing', api.createListingSchema, [
    listing,
    {},
    { ...listing, titleAr: 'a', descriptionAr: 'b', colorAr: 'c', sizeLabel: '', photoIds: [] },
    { ...listing, priceAgorot: '5', noKnownDefects: 'no', sellerChannel: 'shop', editorMode: 1, condition: null },
    { ...listing, priceAgorot: 0.5, regularPriceAgorot: -1.5, estimatedValueAgorot: 10_000_001 },
    { ...listing, photoIds: Array(9).fill('p'), defects: Array(99).fill('x'), fulfillmentOptions: [] },
    { ...listing, variants: Array(31).fill(variant), measurements: { chestWidthCm: 0, waistCm: 301, hipCm: '3' } },
    { ...listing, variants: [{ ...variant, physicalStock: 0.5, variantPriceAgorot: 0 }], measurements: [] },
  ]],
  ['listing edit', api.updateListingSchema, [{}, { titleAr: 'a', colorAr: 'b', sizeLabel: '', priceAgorot: 0, physicalStock: 1000, fulfillmentOptions: 'x' }]],
  ['listing report', api.listingReportSchema, [{}, { reason: 'nope', details: 'a' }, { reason: 3, details: 3 }]],
  ['moderation', api.moderationDecisionSchema, [{}, { decision: 'x', note: 'a'.repeat(401), markInspected: 1 }]],
  ['shop decision', api.merchantDecisionSchema, [{}]],
  ['report decision', api.reportResolveSchema, [{}, { resolution: 'x', note: 'a' }]],
  ['outside sale', api.outsideSaleSchema, [{}, { quantity: 0 }, { quantity: 1.5 }]],
  ['renewal', api.renewListingSchema, [{}, { confirmStockAvailable: false }, { confirmStockAvailable: true }]],
  ['inspection request', api.requestInspectionSchema, [{}, { variantId: '' }]],
  ['inspection report', api.submitInspectionReportSchema, [{}, { finding: 'x', reportNotes: 'a' }]],
  ['inspection decision', api.decideInspectionSchema, [{}, { action: 'decline' }]],
  ['message', api.sendMessageSchema, [{}, { bodyAr: '  ' }, { bodyAr: 'مرحبا' }, { bodyAr: 'a'.repeat(1001), threadId: '' }]],
  ['offer', api.createOfferSchema, [{}, { variantId: 'v', offeredPriceAgorot: -1 }]],
  ['offer answer', api.respondOfferSchema, [{}, { action: 'counter' }, { action: 'counter', counterPriceAgorot: 0 }]],
  ['cart', api.addToCartSchema, [{}, { listingId: 'l', variantId: 'v', quantity: 51 }, { listingId: 'l', variantId: 'v' }]],
  ['checkout', api.startCheckoutSchema, [{}, { items: [] }, { items: Array(51).fill({}) }, { items: [{}] }]],
  ['cancel order', api.cancelOrderSchema, [{}, { reason: 'a' }]],
  ['intake', api.managedIntakeSchema, [{}, { estimatedValueAgorot: 0 }]],
  ['handover', api.handoverOrderSchema, [{}, { actualCollectedAgorot: -1, custodian: 'x', idempotencyKey: 'a' }]],
  ['inspection fee', api.collectInspectionFeeSchema, [{}, { actualCollectedAgorot: 0 }]],
  ['delay choice', api.delayChoiceSchema, [{}, { choice: 'wait', consentedExtraFeeAgorot: -1 }]],
  ['extend pickup', api.extendCollectionSchema, [{}, { extraDays: 15, reason: 'abc' }]],
  ['dispute hold', api.disputeHoldSchema, [{}]],
  ['full refund', api.fullRefundSchema, [{}, { reason: 'abc', receiptRef: '', actualRefundedAgorot: 2 ** 60 }]],
  ['payout method', api.payoutMethodSchema, [{}]],
  ['settlement run', api.runWeeklySettlementSchema, [{}]],
  ['settlement paid', api.markSettlementPaidSchema, [{}, { notes: 'a'.repeat(401) }]],
  ['open dispute', disputes.openDisputeSchema, [{}, { orderId: '', reason: 'x', detailsAr: 'a', evidence: Array(11).fill({}) }]],
  ['dispute reply', disputes.addDisputeResponseSchema, [{}, { bodyAr: 'رد كامل', proposedRemedy: 'partial_refund' }, { bodyAr: 'رد كامل' }]],
  ['accept agreement', disputes.acceptMutualAgreementSchema, [{}, { responseId: '' }]],
  ['dispute decision', disputes.adjudicateDisputeSchema, [
    {},
    { decidedRemedy: 'partial_refund', decisionSummaryAr: 'قرار واضح وكامل' },
    { decidedRemedy: 'partial_refund', decisionSummaryAr: 'قرار واضح وكامل', buyerReliabilityEvent: { eventType: 'no_show', faultSource: 'seller', notesAr: 'ملاحظة' } },
  ]],
  ['appeal', disputes.submitDisputeAppealSchema, [{}]],
  ['appeal decision', disputes.resolveDisputeAppealSchema, [{}]],
  ['reliability event', disputes.recordBuyerReliabilityEventSchema, [{}, { eventType: 'no_show', faultSource: 'seller', notesAr: 'ملاحظة', buyerId: '' }]],
  ['profile edit', profile.updateProfileSchema, [{}, { aliasName: 'a', area: 'b' }]],
  ['onboarding', profile.profileSchema, [{}, { aliasName: 'سامر', area: 'جنين', isAdultConfirmed: false }]],
];

describe('input contracts', () => {
  it.each(cases)('%s', (_name, schema, inputs) => {
    expect(inputs.map((input) => answer(schema, input))).toMatchSnapshot();
  });

  it('server start-up settings', () => {
    const failure = () => serverSettings({
      NODE_ENV: 'staging', PORT: 'x', STAFF_WHATSAPP: '1', ADMIN_BOOTSTRAP_TOKEN: 'short',
      VAPID_SUBJECT: 'x', TRUSTED_ORIGINS: 'ftp://a', DATA_DIR: '',
    });
    expect(failure).toThrowErrorMatchingSnapshot();
  });
});
