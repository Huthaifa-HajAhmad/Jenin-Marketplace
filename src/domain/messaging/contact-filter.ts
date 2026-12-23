import { normalizeDigits } from '../../shared/arabic/normalize';

export const STRUCTURED_PROMPTS_AR = [
  'هل القطعة متوفرة؟',
  'ممكن صورة إضافية؟',
  'ما قياسات القطعة؟',
  'هل توجد عيوب غير مذكورة؟',
] as const;

export type ContactBlockCategory = 'phone' | 'url' | 'email' | 'handle' | 'off_platform';

export interface ChatInspectionResult {
  allowed: boolean;
  matchedCategory?: ContactBlockCategory;
  warningAr?: string;
}

const FORMAT_CHARS_RE = /\p{Cf}/gu;

// Matches URLs, domains, WhatsApp/Telegram shortlinks
const URL_RE =
  /(?:https?:\/\/|www\.|(?:wa\.me|t\.me|bit\.ly|tinyurl\.com|instagram\.com|facebook\.com|fb\.com|snapchat\.com)\b|\b[a-z0-9-]{2,}\.(?:com|net|org|ps|io|co|me)\b)/i;

// Matches emails
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

// Matches @handles
const HANDLE_RE = /(?:^|[^\p{L}\p{N}._%+-])@[a-z0-9._]{3,}/iu;

// Matches explicit off-platform contact instructions in Arabic/English
const OFF_PLATFORM_RE =
  /(?:واتساب|واتس\s*اب|واتس|whatsapp|تيليجرام|تليجرام|تيلجرام|telegram|انستغرام|انستقرام|انستا|instagram|فيسبوك|فيس\s*بوك|facebook|سناب\s*شات|سناب|snapchat|تيك\s*توك|tiktok|تواصل\s*بر[هة]|اتصل\s*على|ابعتلي\s*على\s*الخاص)/i;

// Matches explicit Palestinian/Israeli dialing prefixes or 05x patterns with separators
const PREFIX_PHONE_RE =
  /(?:\+|00)?(?:970|972)[^\p{L}\p{N}]*0?5(?:[^\p{L}\p{N}]*\d){8}|(?<![\p{L}\p{N}])0[^\p{L}\p{N}]*5(?:[^\p{L}\p{N}]*\d){8}(?![\p{L}\p{N}])/u;

// Matches any contiguous digit+separator sequence containing >= 9 digits (never crosses letters like "سم" or "شيكل")
const LONG_DIGIT_RUN_RE = /\d(?:[^\p{L}\p{N}]*\d){8,}/u;

/**
 * Inspects chat text for disguised contact details while preserving garment
 * measurements (e.g. "طول ١٠٥ سم وعرض الصدر ٥٢ سم") and prices ("السعر ١٧٠ شيكل").
 */
export function inspectChatMessage(rawText: string): ChatInspectionResult {
  const normalized = normalizeDigits(rawText).replace(FORMAT_CHARS_RE, '').trim();

  if (!normalized) {
    return {
      allowed: false,
      matchedCategory: 'off_platform',
      warningAr: 'لا يمكن أن تكون الرسالة فارغة.',
    };
  }

  if (EMAIL_RE.test(normalized)) {
    return {
      allowed: false,
      matchedCategory: 'email',
      warningAr: 'لا يُسمح بمشاركة البريد الإلكتروني في الدردشة حفاظاً على خصوصيتك وأمان المعاملة.',
    };
  }

  if (URL_RE.test(normalized)) {
    return {
      allowed: false,
      matchedCategory: 'url',
      warningAr: 'لا يُسمح بإرسال روابط خارجية في المحادثة داخل المنصة.',
    };
  }

  if (HANDLE_RE.test(normalized)) {
    return {
      allowed: false,
      matchedCategory: 'handle',
      warningAr: 'لا يُسمح بمشاركة معرّفات الحسابات (@) أو وسائل التواصل الخارجية.',
    };
  }

  if (PREFIX_PHONE_RE.test(normalized) || LONG_DIGIT_RUN_RE.test(normalized)) {
    return {
      allowed: false,
      matchedCategory: 'phone',
      warningAr:
        'يُمنع مشاركة أرقام الهاتف في المحادثة. يمكنك الاستمرار في السؤال عن المقاسات والسعر والعيوب هنا.',
    };
  }

  if (OFF_PLATFORM_RE.test(normalized)) {
    return {
      allowed: false,
      matchedCategory: 'off_platform',
      warningAr:
        'يُرجى إبقاء التواصل وإتمام الطلب داخل المنصة دون الانتقال إلى تطبيقات خارجية.',
    };
  }

  return { allowed: true };
}
