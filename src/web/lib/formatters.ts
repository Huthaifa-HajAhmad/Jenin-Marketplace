import { formatShekels } from '@shared/arabic/normalize';

// Re-exported so pages get every display and parsing helper from one module.
export { formatShekels, normalizeDigits, parsePositiveArabicDecimal, parseShekelsToAgorot } from '@shared/arabic/normalize';

/**
 * All dates and numbers use Western digits (0-9) and Palestine time.
 * "nu-latn" asks the Arabic locale for Latin digits instead of Arabic-Indic ones.
 */
const LOCALE = 'ar-PS-u-nu-latn';
const TIME_ZONE = 'Asia/Hebron';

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
  consumed: 'مستخدم في طلب',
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

export const REPORT_REASON_LABELS_AR: Record<string, string> = {
  inflated_reference_price: 'سعر قبل الخصم مبالغ فيه',
  suspected_counterfeit: 'يُشتبه أنها تقليد',
  prohibited_item: 'قطعة ممنوعة',
  contact_sharing: 'مشاركة رقم أو حساب تواصل',
  misleading_condition: 'وصف الحالة غير دقيق',
  other: 'سبب آخر',
};

export const REPORT_STATUS_LABELS_AR: Record<string, string> = {
  open: 'بانتظار المراجعة',
  dismissed: 'رُفض البلاغ',
  action_taken: 'تم اتخاذ إجراء',
};

export const ROLE_LABELS_AR: Record<string, string> = {
  user: 'مستخدم',
  staff: 'موظف',
  admin: 'مدير',
};

export const ARCHIVE_REASON_LABELS_AR: Record<string, string> = {
  seller_manual: 'أوقفه البائع',
  seller_withdrawn: 'سحبه البائع',
  expired: 'انتهت مدة الإعلان',
  admin_report: 'أوقفته الإدارة بعد بلاغ',
  admin_moderation: 'أوقفته الإدارة',
  member_removed: 'أُلغيت عضوية صاحبه',
};

export const PAYMENT_METHOD_LABELS_AR: Record<string, string> = {
  cash_shop: 'نقداً من المحل أو المركز',
  bank_transfer: 'تحويل بنكي',
};

export function labelOrFallback(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return '-';
  return map[key] ?? key;
}

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

/** Shared guard: '-' for empty input, the raw text for an unreadable date. */
function formatIso(iso: string | null | undefined, format: Intl.DateTimeFormat): string {
  if (!iso) return '-';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : format.format(date);
}

/** "22 ديسمبر 2026، 10:30 ص" in Palestine time. */
export function formatPalestineDateTime(iso: string | null | undefined): string {
  return formatIso(iso, dateTimeFormat);
}

/** "22 ديسمبر 2026" in Palestine time. */
export function formatPalestineDate(iso: string | null | undefined): string {
  return formatIso(iso, dateFormat);
}

const timeFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });

/** "10:30 ص" in Palestine time. */
export function formatPalestineTime(iso: string): string {
  return formatIso(iso, timeFormat);
}

/** Groups the digits the way WhatsApp shows them: "+970599123456" -> "+970 599 123 456". */
export function formatInternationalPhone(phoneE164: string): string {
  return phoneE164.replace(/^(\+\d{3})(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4');
}

const timeLabelFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });

/** Turns a wall-clock "HH:mm" value (for example quiet hours) into an Arabic label such as "10:00 م". */
export function formatHebronTimeLabel(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return hhmm;
  return timeLabelFormat.format(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2])));
}

/** A whole percentage with Western digits, for example 15 -> "15%". Wrap it in <bdi dir="ltr">. */
export function formatPercent(percent: number, fractionDigits = 0): string {
  return `${percent.toFixed(fractionDigits)}%`;
}

const countFormat = new Intl.NumberFormat(LOCALE);

/** A count with Western digits and thousands separators, for example 1250 -> "1,250". */
export function formatCount(value: number): string {
  return countFormat.format(value);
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

/** A short form of an id that staff, sellers and buyers all see the same way, e.g. "#2a0765bc". */
export function shortReference(id: string): string {
  return `#${id.slice(id.indexOf('_') + 1).slice(0, 8)}`;
}
