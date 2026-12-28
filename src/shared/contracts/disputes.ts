import { z } from 'zod';
import { wholeNumber } from './zod3-behaviour';
import {
  shouldCountAgainstBuyerReliability,
  BUYER_RELIABILITY_EVENT_TYPES,
  BUYER_RELIABILITY_FAULT_SOURCES,
  DISPUTE_REASONS,
  DISPUTE_REMEDIES,
} from '../../domain/disputes/rules';

export function isSafeEvidencePhotoUrl(value: string): boolean {
  const trimmed = value.trim();
  if (/^\/uploads\/[A-Za-z0-9._/-]+$/.test(trimmed) && !trimmed.includes('..')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const disputeEvidenceItemSchema = z.object({
  kind: z.enum(['photo_url', 'receipt_ref', 'measurement_note', 'text_note']).default('text_note'),
  labelAr: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(500),
}).superRefine((item, ctx) => {
  if (item.kind === 'photo_url' && !isSafeEvidencePhotoUrl(item.value)) {
    ctx.addIssue({
      code: 'custom',
      path: ['value'],
      message: 'رابط الصورة المرفقة يجب أن يبدأ بـ https:// أو /uploads/.',
    });
  }
});

export type DisputeEvidenceItem = z.infer<typeof disputeEvidenceItemSchema>;

export const openDisputeSchema = z.object({
  orderId: z.string().trim().min(1, 'يرجى اختيار الطلب أولاً'),
  reason: z.enum(DISPUTE_REASONS),
  requestedRemedy: z.enum(DISPUTE_REMEDIES),
  detailsAr: z.string().trim().min(8, 'يرجى توضيح تفاصيل الشكوى بشكل كافٍ (8 أحرف على الأقل)').max(2000),
  disputedAmountAgorot: wholeNumber().positive().max(10_000_000).optional(),
  evidence: z.array(disputeEvidenceItemSchema).max(10).default([]),
});

export const addDisputeResponseSchema = z.object({
  kind: z.enum(['response', 'evidence', 'agreement_proposal', 'admin_note']).default('response'),
  bodyAr: z.string().trim().min(4, 'يرجى كتابة الرد أو الدليل المرفق').max(2000),
  evidence: z.array(disputeEvidenceItemSchema).max(10).default([]),
  proposedRemedy: z.enum(DISPUTE_REMEDIES).optional(),
  proposedAmountAgorot: wholeNumber().min(0).max(10_000_000).optional(),
}).refine(
  input => input.proposedRemedy !== 'partial_refund' || (input.proposedAmountAgorot ?? 0) > 0,
  { message: 'أدخل مبلغ الاسترداد الجزئي.', path: ['proposedAmountAgorot'] },
);

export const acceptMutualAgreementSchema = z.object({
  responseId: z.string().trim().min(1).optional(),
  confirmationNoteAr: z.string().trim().max(500).optional(),
});

const incident = z.object({
  eventType: z.enum(BUYER_RELIABILITY_EVENT_TYPES),
  faultSource: z.enum(BUYER_RELIABILITY_FAULT_SOURCES),
  notesAr: z.string().trim().min(4).max(600),
});

function matchesFaultSource(event: z.infer<typeof incident>) {
  return !shouldCountAgainstBuyerReliability(event.eventType) || event.faultSource === 'buyer';
}

const faultMessage = 'لا يمكن تحميل المشتري مسؤولية خطأ من جهة أخرى.';

export const adjudicateDisputeSchema = z.object({
  decidedRemedy: z.enum(DISPUTE_REMEDIES),
  decidedRefundAgorot: wholeNumber().min(0).max(10_000_000).optional(),
  decisionSummaryAr: z.string().trim().min(8, 'يرجى كتابة أسباب وتفاصيل القرار بوضوح').max(2000),
  overrideResponseWindow: z.boolean().optional(),
  buyerReliabilityEvent: incident.refine(matchesFaultSource, faultMessage).optional(),
}).refine(
  input => input.decidedRemedy !== 'partial_refund' || (input.decidedRefundAgorot ?? 0) > 0,
  { message: 'أدخل مبلغ الاسترداد الجزئي.', path: ['decidedRefundAgorot'] },
);

export const submitDisputeAppealSchema = z.object({
  reasonAr: z.string().trim().min(8, 'يرجى توضيح سبب الاستئناف أو الدليل الإضافي').max(2000),
  evidence: z.array(disputeEvidenceItemSchema).max(10).default([]),
});

export const resolveDisputeAppealSchema = z.object({
  outcome: z.enum(['upheld', 'overturned', 'modified']),
  decidedRemedy: z.enum(DISPUTE_REMEDIES),
  decidedRefundAgorot: wholeNumber().min(0).max(10_000_000).optional(),
  appealDecisionAr: z.string().trim().min(8, 'يرجى كتابة قرار الاستئناف النهائي وأسبابه').max(2000),
}).refine(
  input => input.decidedRemedy !== 'partial_refund' || (input.decidedRefundAgorot ?? 0) > 0,
  { message: 'أدخل مبلغ الاسترداد الجزئي.', path: ['decidedRefundAgorot'] },
);

export const recordBuyerReliabilityEventSchema = incident.extend({
  buyerId: z.string().trim().min(1, 'معرّف المشتري مطلوب'),
  orderId: z.string().trim().min(1).optional(),
  disputeId: z.string().trim().min(1).optional(),
}).refine(matchesFaultSource, faultMessage);
