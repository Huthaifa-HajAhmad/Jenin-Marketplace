import { normalizeDigits } from '../../shared/arabic/normalize';

export const NOTIFICATION_CATEGORIES = [
  'orders',
  'messages',
  'payouts',
  'disputes',
  'discovery',
  'donations',
  'security',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type NotificationEventType =
  | 'order_created'
  | 'order_status_changed'
  | 'message_received'
  | 'payout_ready'
  | 'payout_paid'
  | 'payout_invalidated'
  | 'dispute_opened'
  | 'dispute_updated'
  | 'dispute_replied'
  | 'dispute_decided'
  | 'listing_moderated'
  | 'offer_update'
  | 'inspection_update'
  | 'merchant_decision'
  | 'saved_search_match'
  | 'favorite_price_drop'
  | 'donation_private_update'
  | 'account_security';

export type NotificationDeliveryStatus =
  | 'queued'
  | 'deferred_quiet_hours'
  | 'deferred_digest'
  | 'delivered'
  | 'suppressed';

export type NotificationDigestMode = 'instant' | 'daily';

export interface NotificationPreferencesData {
  ordersEnabled: boolean;
  messagesEnabled: boolean;
  payoutsEnabled: boolean;
  disputesEnabled: boolean;
  discoveryEnabled: boolean;
  donationsEnabled: boolean;
  securityEnabled: boolean;
  quietHoursEnabled: boolean;
  quietStartMinutes: number;
  quietEndMinutes: number;
  lockScreenPrivateMode: boolean;
  digestMode: NotificationDigestMode;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesData = {
  ordersEnabled: true,
  messagesEnabled: true,
  payoutsEnabled: true,
  disputesEnabled: true,
  discoveryEnabled: true,
  donationsEnabled: true,
  securityEnabled: true,
  quietHoursEnabled: false,
  quietStartMinutes: 22 * 60,
  quietEndMinutes: 7 * 60,
  lockScreenPrivateMode: true,
  digestMode: 'instant',
};

export const NOTIFICATION_CATEGORY_LABELS_AR: Record<NotificationCategory, string> = {
  orders: 'الطلبات والتسليم',
  messages: 'الرسائل والمحادثات',
  payouts: 'الدفعات والتسويات',
  disputes: 'الإرجاع والشكاوى',
  discovery: 'البحث المحفوظ وتخفيضات الأسعار',
  donations: 'التبرعات الخاصة',
  security: 'أمان الحساب',
};

const SAFE_LOCK_SCREEN_BODY_AR: Record<NotificationCategory, string> = {
  orders: 'تحديث على طلبك في سوق جنين',
  messages: 'لديك رسالة جديدة في سوق جنين',
  payouts: 'تحديث مالي على حسابك في سوق جنين',
  disputes: 'تحديث على حالة شكوى في سوق جنين',
  discovery: 'تحديث جديد على عناصر المتابعة والبحث',
  donations: 'لديك تحديث خاص في سوق جنين',
  security: 'تنبيه أمان لحسابك في سوق جنين',
};

export const PALESTINE_TIMEZONE = 'Asia/Hebron';
export const DAILY_DIGEST_MINUTES_LOCAL = 9 * 60; // 09:00 local time

export function getLocalMinutesInTimezone(
  date: Date,
  timeZone: string = PALESTINE_TIMEZONE,
): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    if (Number.isFinite(hour) && Number.isFinite(minute)) {
      return (hour % 24) * 60 + minute;
    }
  } catch {
    // Fallback to UTC+2 when Intl timeZone is unavailable
  }
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return (utcMinutes + 120) % 1440;
}

export function isWithinQuietHours(
  date: Date,
  prefs: Pick<NotificationPreferencesData, 'quietHoursEnabled' | 'quietStartMinutes' | 'quietEndMinutes'>,
  timeZone: string = PALESTINE_TIMEZONE,
): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const start = ((prefs.quietStartMinutes % 1440) + 1440) % 1440;
  const end = ((prefs.quietEndMinutes % 1440) + 1440) % 1440;
  if (start === end) return false;

  const localMin = getLocalMinutesInTimezone(date, timeZone);
  if (start < end) {
    return localMin >= start && localMin < end;
  }
  return localMin >= start || localMin < end;
}

export function computeQuietHoursResumeAtIso(
  date: Date,
  prefs: Pick<NotificationPreferencesData, 'quietHoursEnabled' | 'quietStartMinutes' | 'quietEndMinutes'>,
  timeZone: string = PALESTINE_TIMEZONE,
): string {
  if (!isWithinQuietHours(date, prefs, timeZone)) {
    return date.toISOString();
  }
  const end = ((prefs.quietEndMinutes % 1440) + 1440) % 1440;
  const localMin = getLocalMinutesInTimezone(date, timeZone);
  let deltaMinutes = end - localMin;
  if (deltaMinutes <= 0) {
    deltaMinutes += 1440;
  }
  // Add 1 minute buffer and zero out seconds to guarantee local time is past quiet end
  const baseMs = Math.floor(date.getTime() / 60_000) * 60_000;
  let resume = new Date(baseMs + (deltaMinutes + 1) * 60_000);
  if (isWithinQuietHours(resume, prefs, timeZone)) {
    const resumeLocal = getLocalMinutesInTimezone(resume, timeZone);
    let extra = end - resumeLocal;
    if (extra <= 0) extra += 1440;
    resume = new Date(resume.getTime() + (extra + 1) * 60_000);
  }
  return resume.toISOString();
}

export function computeDailyDigestDeliverAtIso(
  date: Date,
  prefs: Pick<NotificationPreferencesData, 'quietHoursEnabled' | 'quietStartMinutes' | 'quietEndMinutes'>,
  timeZone: string = PALESTINE_TIMEZONE,
): string {
  const localMin = getLocalMinutesInTimezone(date, timeZone);
  let deltaMinutes = DAILY_DIGEST_MINUTES_LOCAL - localMin;
  if (deltaMinutes <= 0) {
    deltaMinutes += 1440;
  }

  const baseMs = Math.floor(date.getTime() / 60_000) * 60_000;
  let candidate = new Date(baseMs + deltaMinutes * 60_000);
  const candidateLocal = getLocalMinutesInTimezone(candidate, timeZone);
  let dstDiff = DAILY_DIGEST_MINUTES_LOCAL - candidateLocal;
  if (dstDiff > 720) dstDiff -= 1440;
  if (dstDiff < -720) dstDiff += 1440;
  if (dstDiff !== 0) {
    candidate = new Date(candidate.getTime() + dstDiff * 60_000);
  }

  if (isWithinQuietHours(candidate, prefs, timeZone)) {
    return computeQuietHoursResumeAtIso(candidate, prefs, timeZone);
  }
  return candidate.toISOString();
}

export function parseTimeToMinutes(raw: string): number | null {
  const normalized = normalizeDigits(raw).trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(normalized);
  if (!match) return null;
  const hours = Number.parseInt(match[1]!, 10);
  const minutes = Number.parseInt(match[2]!, 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const safe = ((Math.trunc(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isCategoryEnabled(
  category: NotificationCategory,
  prefs: NotificationPreferencesData,
): boolean {
  switch (category) {
    case 'orders':
      return prefs.ordersEnabled;
    case 'messages':
      return prefs.messagesEnabled;
    case 'payouts':
      return prefs.payoutsEnabled;
    case 'disputes':
      return prefs.disputesEnabled;
    case 'discovery':
      return prefs.discoveryEnabled;
    case 'donations':
      return prefs.donationsEnabled;
    case 'security':
      return true;
  }
}

export function buildLockScreenPreview(input: {
  category: NotificationCategory;
  titleAr: string;
  bodyAr: string;
  lockScreenPrivateMode: boolean;
}): { lockScreenTitleAr: string; lockScreenBodyAr: string } {
  // Donations, payouts, and disputes always hide sensitive details on lock screen.
  // When lockScreenPrivateMode is enabled (default), ALL categories omit garment titles & details.
  const forceSafe =
    input.lockScreenPrivateMode ||
    input.category === 'donations' ||
    input.category === 'payouts' ||
    input.category === 'disputes';

  if (forceSafe) {
    return {
      lockScreenTitleAr: 'سوق جنين للملابس',
      lockScreenBodyAr: SAFE_LOCK_SCREEN_BODY_AR[input.category],
    };
  }

  return {
    lockScreenTitleAr: input.titleAr.slice(0, 80),
    lockScreenBodyAr: input.bodyAr.slice(0, 120),
  };
}

export function isQualifyingPriceDrop(oldPriceAgorot: number, newPriceAgorot: number): boolean {
  return (
    Number.isInteger(oldPriceAgorot) &&
    Number.isInteger(newPriceAgorot) &&
    newPriceAgorot > 0 &&
    newPriceAgorot < oldPriceAgorot
  );
}

export function computePriceDropPct(oldPriceAgorot: number, newPriceAgorot: number): number {
  if (!isQualifyingPriceDrop(oldPriceAgorot, newPriceAgorot)) return 0;
  return Math.round(((oldPriceAgorot - newPriceAgorot) / oldPriceAgorot) * 100);
}
