import type { SellerChannel } from '../pricing/fees';

export const DISPUTE_RESPONSE_WINDOW_HOURS = 48;
export const MAX_DISPUTE_APPEALS = 1;
export const RELIABILITY_WINDOW_DAYS = 90;

export const DISPUTE_REASONS = [
  'undisclosed_defect',
  'wrong_item',
  'measurement_mismatch',
  'fit_or_change_of_mind',
  'courier_damage',
  'non_delivery',
  'other',
] as const;

export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABELS_AR: Record<DisputeReason, string> = {
  undisclosed_defect: 'عيب غير معلن في القطعة',
  wrong_item: 'قطعة خاطئة أو مختلفة عن الإعلان',
  measurement_mismatch: 'اختلاف جوهري في المقاس أو القياسات',
  fit_or_change_of_mind: 'المقاس غير مناسب أو تغيير رأي (إرجاع اختياري)',
  courier_damage: 'ضرر أو خطأ أثناء التوصيل',
  non_delivery: 'عدم استلام الطلب',
  other: 'سبب آخر',
};

export const DISPUTE_REMEDIES = [
  'full_refund',
  'partial_refund',
  'return_and_refund',
  'exchange',
  'compensation',
  'dismissed',
] as const;

export type DisputeRemedy = (typeof DISPUTE_REMEDIES)[number];

export const DISPUTE_REMEDY_LABELS_AR: Record<DisputeRemedy, string> = {
  full_refund: 'استرداد كامل للمبلغ',
  partial_refund: 'استرداد جزئي للمبلغ',
  return_and_refund: 'إرجاع القطعة واسترداد المبلغ',
  exchange: 'استبدال القطعة',
  compensation: 'تعويض متفق عليه',
  dismissed: 'رفض الشكوى وإغلاقها',
};

export const DISPUTE_STATUSES = [
  'open_awaiting_response',
  'responded_under_review',
  'mutual_agreement',
  'decided',
  'appealed',
  'final_closed',
] as const;

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_STATUS_LABELS_AR: Record<DisputeStatus, string> = {
  open_awaiting_response: 'مفتوحة — بانتظار رد الطرف الآخر (48 ساعة)',
  responded_under_review: 'تم الرد — قيد مراجعة الإدارة',
  mutual_agreement: 'اتفاق موثّق بين الطرفين',
  decided: 'صدر قرار الإدارة (يحق الاعتراض مرة واحدة)',
  appealed: 'قيد مراجعة الاستئناف',
  final_closed: 'مغلقة بقرار نهائي',
};

export const REFUND_PROCESSING_STATUSES = [
  'not_applicable',
  'pending_cash_refund',
  'completed',
] as const;

export type RefundProcessingStatus = (typeof REFUND_PROCESSING_STATUSES)[number];

export const REFUND_PROCESSING_LABELS_AR: Record<RefundProcessingStatus, string> = {
  not_applicable: 'لا يتطلب صرف استرداد نقدي',
  pending_cash_refund: 'تمت الموافقة على الاسترداد — بانتظار الصرف',
  completed: 'تم تنفيذ الاسترداد المالي',
};

export const DISPUTE_RESPONSE_KINDS = [
  'response',
  'evidence',
  'agreement_proposal',
  'agreement_accepted',
  'admin_note',
  'appeal',
] as const;

export type DisputeResponseKind = (typeof DISPUTE_RESPONSE_KINDS)[number];

export const BUYER_RELIABILITY_EVENT_TYPES = [
  'justified_refusal',
  'unjustified_refusal',
  'no_show',
  'emergency_exception',
] as const;

export type BuyerReliabilityEventType = (typeof BUYER_RELIABILITY_EVENT_TYPES)[number];

export const BUYER_RELIABILITY_EVENT_LABELS_AR: Record<BuyerReliabilityEventType, string> = {
  justified_refusal: 'رفض مبرّر (خطأ في الوصف أو عيب غير معلن)',
  unjustified_refusal: 'رفض غير مبرّر عند التسليم',
  no_show: 'عدم حضور / عدم استلام بدون عذر',
  emergency_exception: 'ظرف طارئ أو إغلاق أو استثناء مبرّر',
};

export const BUYER_RELIABILITY_FAULT_SOURCES = [
  'buyer',
  'seller_misdescription',
  'seller_defect',
  'courier',
  'external',
] as const;

export type BuyerReliabilityFaultSource = (typeof BUYER_RELIABILITY_FAULT_SOURCES)[number];

export const BUYER_RELIABILITY_TIERS = [
  'normal',
  'warning',
  'delivery_prepayment',
  'cod_restricted',
  'manual_review',
] as const;

export type BuyerReliabilityTier = (typeof BUYER_RELIABILITY_TIERS)[number];

export const BUYER_RELIABILITY_TIER_LABELS_AR: Record<BuyerReliabilityTier, string> = {
  normal: 'عادي — سجل سليم',
  warning: 'تنبيه أول (خلال 90 يوماً)',
  delivery_prepayment: 'دفع رسوم التوصيل مسبقاً',
  cod_restricted: 'تقييد مؤقت للدفع عند الاستلام (الاستلام من المحل متاح)',
  manual_review: 'مراجعة يدوية من الإدارة',
};

export interface ComplaintGuardInput {
  status: string;
  paymentStatus: string;
  custodyStatus: string;
  handedOverAt: string | null;
  returnWindowHours: number;
}

/**
 * Whether a new complaint may be opened. A buyer or seller can complain while the order is on its way
 * and, after the handover, until the return window saved on the order ends. That is also when the
 * seller's money may be paid out, so a late complaint never reaches a prepared payout. Each of the two
 * stages allows one complaint: an answered one continues as an appeal. Staff may always open one.
 */
export function canOpenComplaint(
  order: ComplaintGuardInput,
  context: { isStaff: boolean; earlierComplaintsAt: readonly string[]; nowIso: string },
): { ok: true } | { ok: false; error: string } {
  if (order.status === 'cancelled' || order.paymentStatus === 'refunded' || order.custodyStatus === 'refunded') {
    return { ok: false, error: 'لا يمكن فتح نزاع على طلب ملغى أو مُسترد بالكامل مسبقاً.' };
  }
  if (context.isStaff) return { ok: true };
  const { handedOverAt } = order;
  if (handedOverAt !== null && Date.parse(handedOverAt) + order.returnWindowHours * 3_600_000 <= Date.parse(context.nowIso)) {
    return { ok: false, error: 'انتهت مهلة الإرجاع لهذا الطلب. تواصل مع المحل إن كانت هناك مشكلة.' };
  }
  if (context.earlierComplaintsAt.some((openedAt) => handedOverAt === null || openedAt >= handedOverAt)) {
    return { ok: false, error: 'فُتحت شكوى على هذا الطلب من قبل. يمكنك الاعتراض على قرارها من صفحتها.' };
  }
  return { ok: true };
}

export function computeDisputeResponseDueAt(openedAtIso: string): string {
  const openedMs = new Date(openedAtIso).getTime();
  return new Date(openedMs + DISPUTE_RESPONSE_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
}

export function isRefundRemedy(remedy: DisputeRemedy): boolean {
  return (
    remedy === 'full_refund' ||
    remedy === 'partial_refund' ||
    remedy === 'return_and_refund'
  );
}

export function canAdjudicateDispute(params: {
  status: DisputeStatus;
  responseDueAt: string;
  nowIso: string;
  overrideResponseWindow?: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (params.status !== 'open_awaiting_response' && params.status !== 'responded_under_review') {
    return { ok: false, error: 'صدر قرار على هذه القضية مسبقاً.' };
  }
  if (params.status === 'open_awaiting_response' && !params.overrideResponseWindow) {
    const nowMs = new Date(params.nowIso).getTime();
    const dueMs = new Date(params.responseDueAt).getTime();
    if (nowMs < dueMs) {
      return {
        ok: false,
        error: 'مهلة رد الطرف الآخر (48 ساعة) ما زالت سارية. انتظر الرد أو انتهاء المهلة قبل إصدار القرار.',
      };
    }
  }
  return { ok: true };
}

export function canSubmitAppeal(params: {
  status: DisputeStatus;
  appealCount: number;
}): { ok: true } | { ok: false; error: string } {
  if (params.appealCount >= MAX_DISPUTE_APPEALS) {
    return {
      ok: false,
      error: 'تم استخدام حق الاستئناف الوحيد المسموح به لهذه القضية ولا يمكن تقديم استئناف إضافي.',
    };
  }
  if (params.status !== 'decided') {
    return {
      ok: false,
      error: 'يمكن تقديم الاستئناف فقط بعد صدور قرار الإدارة الأولي وقبل إغلاق القضية نهائياً.',
    };
  }
  return { ok: true };
}

export function shouldCountAgainstBuyerReliability(eventType: BuyerReliabilityEventType): boolean {
  return eventType === 'unjustified_refusal' || eventType === 'no_show';
}

export interface ReliabilityEventInput {
  eventType: BuyerReliabilityEventType;
  countsAgainstReliability: boolean;
  createdAt: string;
}

export interface BuyerReliabilitySummary {
  tier: BuyerReliabilityTier;
  tierLabelAr: string;
  unjustifiedCount90d: number;
  justifiedCount90d: number;
  emergencyCount90d: number;
  totalEvents: number;
  requiresDeliveryPrepayment: boolean;
  codRestricted: boolean;
  shopPickupAllowed: true;
  windowDays: number;
}

export function computeBuyerReliabilitySummary(
  events: ReliabilityEventInput[],
  nowIso: string,
): BuyerReliabilitySummary {
  const cutoffMs = new Date(nowIso).getTime() - RELIABILITY_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  let unjustifiedCount90d = 0;
  let justifiedCount90d = 0;
  let emergencyCount90d = 0;

  for (const ev of events) {
    const evMs = new Date(ev.createdAt).getTime();
    if (evMs < cutoffMs) continue;

    if (ev.countsAgainstReliability && shouldCountAgainstBuyerReliability(ev.eventType)) {
      unjustifiedCount90d += 1;
    } else if (ev.eventType === 'justified_refusal') {
      justifiedCount90d += 1;
    } else if (ev.eventType === 'emergency_exception') {
      emergencyCount90d += 1;
    }
  }

  let tier: BuyerReliabilityTier = 'normal';
  if (unjustifiedCount90d >= 4) {
    tier = 'manual_review';
  } else if (unjustifiedCount90d === 3) {
    tier = 'cod_restricted';
  } else if (unjustifiedCount90d === 2) {
    tier = 'delivery_prepayment';
  } else if (unjustifiedCount90d === 1) {
    tier = 'warning';
  }

  return {
    tier,
    tierLabelAr: BUYER_RELIABILITY_TIER_LABELS_AR[tier],
    unjustifiedCount90d,
    justifiedCount90d,
    emergencyCount90d,
    totalEvents: events.length,
    requiresDeliveryPrepayment: unjustifiedCount90d >= 2,
    codRestricted: unjustifiedCount90d >= 3,
    shopPickupAllowed: true,
    windowDays: RELIABILITY_WINDOW_DAYS,
  };
}

export function describeReturnEligibilityAr(params: {
  sellerChannel: SellerChannel;
  reason: DisputeReason;
}): string {
  if (
    params.reason === 'undisclosed_defect' ||
    params.reason === 'wrong_item' ||
    params.reason === 'measurement_mismatch'
  ) {
    return 'حماية مشتركة ضد عدم المطابقة والعيوب غير المعلنة: يتحمّل البائع تكلفة الإرجاع عند ثبوت الخطأ، سواء كان فرداً أو محلاً.';
  }
  if (params.reason === 'fit_or_change_of_mind') {
    if (params.sellerChannel === 'merchant') {
      return 'إرجاع اختياري لمشتريات المحل: المهلة المقترحة 48 ساعة من الاستلام ويدفع المشتري أجرة إعادة القطعة.';
    }
    return 'إرجاع اختياري لمشتريات الأفراد: يخضع لموافقة البائع الفردي وعند الموافقة يدفع المشتري أجرة إعادة القطعة.';
  }
  if (params.reason === 'courier_damage') {
    return 'تُراجع القضية وفق سجل العهدة والتسليم لتحديد مسؤولية شركة التوصيل وحفظ حقوق الطرفين.';
  }
  return 'تُراجع الشكوى بشكل خاص بناءً على سجل الطلب والرسائل والأدلة المرفقة مع تجميد المبلغ المتنازع عليه.';
}

export const ACTIVE_DISPUTE_STATUSES: DisputeStatus[] = [
  'open_awaiting_response',
  'responded_under_review',
  'appealed',
];
