import { formatShekels } from '@shared/arabic/normalize';

export const ORDER_STATUS_LABELS_AR: Record<string, string> = {
  pending_seller_confirmation: 'بانتظار تأكيد البائع',
  confirmed_preparing: 'مؤكد — قيد التجهيز',
  ready_for_handover: 'جاهز للتسليم',
  completed: 'مكتمل',
  cancelled: 'ملغى',
};

export const CUSTODY_STATUS_LABELS_AR: Record<string, string> = {
  with_seller: 'بعهدة البائع',
  at_hub: 'في مركز جنين',
  dispatched_courier: 'مع شركة التوصيل',
  handed_over: 'تم التسليم للمشتري',
  refunded: 'مُسترد',
  cancelled: 'ملغى',
};

export const PAYMENT_STATUS_LABELS_AR: Record<string, string> = {
  outstanding: 'غير محصّل بعد',
  collected: 'تم التحصيل',
  partially_refunded: 'مُسترد جزئياً',
  refunded: 'مُسترد بالكامل',
};

export const FULFILLMENT_LABELS_AR: Record<string, string> = {
  shop_pickup: 'استلام مجاني من المحل في جنين',
  hub_delivery: 'توصيل مُجمّع من المركز',
  direct_courier: 'توصيل مباشر عبر شركة معتمدة',
};

export const INSPECTION_STATUS_LABELS_AR: Record<string, string> = {
  requested: 'بانتظار تأكيد البائع',
  confirmed_reserved: 'محجوز — بانتظار الفحص',
  report_ready: 'تقرير الفحص جاهز لقرارك',
  proceeded: 'تم التحويل إلى الدفع',
  declined: 'تم التراجع وتحرير القطعة',
  expired: 'انتهت المهلة',
  cancelled: 'ملغى',
};

export const INSPECTION_FINDING_LABELS_AR: Record<string, string> = {
  match: 'مطابق للوصف والقياسات',
  disclosed_flaw: 'مطابق مع ملاحظة العيوب المعلنة',
  material_mismatch: 'عدم مطابقة جوهري',
};

export const OFFER_STATUS_LABELS_AR: Record<string, string> = {
  pending: 'بانتظار رد البائع',
  countered: 'عرض مقابل',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  expired: 'منتهي الصلاحية',
};

export const CONSOLIDATION_STATUS_LABELS_AR: Record<string, string> = {
  waiting_arrivals: 'بانتظار وصول القطع للمركز',
  delayed_buyer_choice: 'تأخر أحد البائعين — يرجى اختيار الإجراء',
  ready_for_collection: 'جاهز للاستلام / التسليم',
  dispatched: 'خرج للتوصيل',
  completed: 'مكتمل',
};

export const LEDGER_ENTRY_LABELS_AR: Record<string, string> = {
  order_gross_collected: 'مبلغ مبيع محصّل',
  platform_commission: 'عمولة المنصة',
  inspection_fee_seller: 'رسوم فحص محمّلة على البائع',
  inbound_transport_deduction: 'خصم تكلفة النقل الوارد',
  dispute_hold: 'تعليق مبلغ نزاع',
  dispute_release: 'فك تعليق نزاع',
  full_refund_gross_reversal: 'عكس مبلغ طلب مُسترد بالكامل',
  full_refund_commission_reversal: 'عكس عمولة طلب مُسترد',
  partial_refund_gross_reversal: 'عكس مبلغ طلب مُسترد جزئياً',
  partial_refund_commission_reversal: 'عكس عمولة طلب مُسترد جزئياً',
  payout_disbursed: 'صرف دفعة أسبوعية',
};

export const SETTLEMENT_STATUS_LABELS_AR: Record<string, string> = {
  ready: 'جاهزة للصرف',
  paid: 'مدفوعة',
  invalidated: 'ملغاة لتغيّر الرصيد',
};

export function labelOrFallback(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return '-';
  return map[key] ?? key;
}

export function formatPalestineDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('ar-PS', {
      timeZone: 'Asia/Hebron',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatDeadlineCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

export function toArabicIndicDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

/**
 * Formats shekels wrapped in Unicode Left-to-Right Isolate (LRI/PDI)
 * for plain-text contexts like <option> where <bdi> elements cannot be used.
 */
export function formatBidiShekels(
  agorot: number,
  options?: { alwaysDecimals?: boolean },
): string {
  return `\u2066${formatShekels(agorot, options)}\u2069`;
}
