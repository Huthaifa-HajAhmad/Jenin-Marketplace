import type { DisputeCaseDto, DisputeDetailResponse } from '@web/lib/disputes-api';
import { parseShekelsToAgorot } from '@web/lib/formatters';
import { executeAdminFullRefund, executeAdminPartialRefund } from '@web/lib/refund-api';

type DisputeOrder = NonNullable<DisputeDetailResponse['order']>;

const DEFAULT_REFUND_REASON = 'تنفيذ قرار الاسترداد للنزاع';

/** The amount the buyer gets back: the decided refund when staff set one, otherwise the disputed amount. */
export function refundDueAgorot(dispute: DisputeCaseDto): number {
  return dispute.decidedRefundAgorot != null && dispute.decidedRefundAgorot > 0
    ? dispute.decidedRefundAgorot
    : dispute.disputedAmountAgorot;
}

/** The staff decision text, cut to 400 characters, or a default reason when it is too short. */
function refundReason(dispute: DisputeCaseDto): string {
  const rawReason = dispute.decisionSummaryAr?.trim() || DEFAULT_REFUND_REASON;
  return rawReason.length >= 3 ? rawReason.slice(0, 400) : DEFAULT_REFUND_REASON;
}

/**
 * Records the cash refund a case decided. It is partial when the remedy says so or when the
 * amount is below the order total; the part above the item price is the delivery fee refund.
 */
export function executeDisputeRefund(
  dispute: DisputeCaseDto,
  order: DisputeOrder | null,
  confirmedAgorot: number,
  receiptRef?: string,
) {
  const orderTotalAgorot = order ? order.subtotalAgorot + order.deliveryFeeAgorot : null;
  const isPartial =
    dispute.decidedRemedy === 'partial_refund' ||
    (orderTotalAgorot !== null && confirmedAgorot < orderTotalAgorot);
  const reason = refundReason(dispute);
  const idempotencyKey = `dispute-refund-${dispute.id}`;
  if (!isPartial) {
    return executeAdminFullRefund(dispute.orderId, {
      reason,
      receiptRef,
      actualRefundedAgorot: confirmedAgorot,
      idempotencyKey,
    });
  }
  if (!order) {
    return Promise.reject(
      new Error('تعذّر تحميل تفاصيل الطلب لتحديد تقسيم الاسترداد الجزئي. أعد تحميل الصفحة.'),
    );
  }
  const coversDelivery = confirmedAgorot > order.subtotalAgorot;
  const principalAgorot = coversDelivery ? order.subtotalAgorot : confirmedAgorot;
  const deliveryRefundAgorot = coversDelivery ? confirmedAgorot - order.subtotalAgorot : undefined;
  return executeAdminPartialRefund(dispute.orderId, {
    reason,
    principalAgorot,
    ...(deliveryRefundAgorot && deliveryRefundAgorot > 0 ? { deliveryRefundAgorot } : {}),
    receiptRef,
    actualRefundedAgorot: confirmedAgorot,
    releaseDisputeHold: true,
    idempotencyKey,
  });
}

/** Checks the staff member's cash confirmation. Returns the amount, or the Arabic error to show. */
export function checkCashRefund(
  dispute: DisputeCaseDto,
  confirmed: boolean,
  amountInput: string,
): { ok: true; agorot: number } | { ok: false; error: string } {
  if (!confirmed) {
    return { ok: false, error: 'يرجى تأكيد تسليم المبلغ النقدي للمشتري قبل تنفيذ الاسترداد.' };
  }
  const agorot = parseShekelsToAgorot(amountInput.trim());
  if (agorot === null || agorot <= 0) {
    return { ok: false, error: 'يرجى إدخال المبلغ النقدي المصروف بالشيكل بشكل صحيح (مثال: 45.5).' };
  }
  if (agorot !== refundDueAgorot(dispute)) {
    return { ok: false, error: 'المبلغ النقدي المؤكَّد لا يطابق مبلغ الاسترداد المقرَّر في القضية.' };
  }
  return { ok: true, agorot };
}
