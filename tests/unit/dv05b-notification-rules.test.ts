import { describe, expect, it } from 'vitest';
import {
  buildLockScreenPreview,
  computeDailyDigestDeliverAtIso,
  computePriceDropPct,
  computeQuietHoursResumeAtIso,
  DAILY_DIGEST_MINUTES_LOCAL,
  DEFAULT_NOTIFICATION_PREFERENCES,
  formatMinutesToTime,
  getLocalMinutesInTimezone,
  isCategoryEnabled,
  isQualifyingPriceDrop,
  isWithinQuietHours,
  parseTimeToMinutes,
} from '../../src/domain/notifications/rules';

describe('DV-05B Unit: Notification Domain Rules, Quiet Hours & Lock-Screen Privacy', () => {
  it('evaluates overnight quiet hours in Asia/Hebron timezone', () => {
    const prefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      quietHoursEnabled: true,
      quietStartMinutes: 22 * 60, // 22:00
      quietEndMinutes: 7 * 60, // 07:00
    };

    // December in Palestine is UTC+2: 21:30 UTC = 23:30 Asia/Hebron (inside quiet hours)
    const lateNight = new Date('2026-12-10T21:30:00.000Z');
    expect(isWithinQuietHours(lateNight, prefs)).toBe(true);

    // 04:00 UTC = 06:00 Asia/Hebron (inside quiet hours)
    const earlyMorning = new Date('2026-12-11T04:00:00.000Z');
    expect(isWithinQuietHours(earlyMorning, prefs)).toBe(true);

    // 05:15 UTC = 07:15 Asia/Hebron (outside quiet hours)
    const afterQuiet = new Date('2026-12-11T05:15:00.000Z');
    expect(isWithinQuietHours(afterQuiet, prefs)).toBe(false);

    // Resume time from 23:30 local should be next morning 07:00 local (05:00 UTC)
    const resumeIso = computeQuietHoursResumeAtIso(lateNight, prefs);
    const resumeDate = new Date(resumeIso);
    expect(resumeDate.getTime()).toBeGreaterThan(lateNight.getTime());
    expect(isWithinQuietHours(resumeDate, prefs)).toBe(false);
  });

  it('evaluates same-day quiet hours window accurately', () => {
    const prefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      quietHoursEnabled: true,
      quietStartMinutes: 13 * 60, // 13:00
      quietEndMinutes: 15 * 60, // 15:00
    };

    // 12:00 UTC = 14:00 Asia/Hebron
    const duringWindow = new Date('2026-12-10T12:00:00.000Z');
    expect(isWithinQuietHours(duringWindow, prefs)).toBe(true);

    // 14:00 UTC = 16:00 Asia/Hebron
    const afterWindow = new Date('2026-12-10T14:00:00.000Z');
    expect(isWithinQuietHours(afterWindow, prefs)).toBe(false);

    const disabled = { ...prefs, quietHoursEnabled: false };
    expect(isWithinQuietHours(duringWindow, disabled)).toBe(false);
  });

  it('parses and formats HH:MM time strings including Arabic-Indic digits', () => {
    expect(parseTimeToMinutes('22:30')).toBe(22 * 60 + 30);
    expect(parseTimeToMinutes('٠٧:٠٠')).toBe(7 * 60);
    expect(parseTimeToMinutes('25:00')).toBeNull();
    expect(formatMinutesToTime(7 * 60 + 5)).toBe('07:05');
  });

  it('masks garment titles, amounts, and recipient identities on lock screens', () => {
    const sensitiveTitle = 'انخفض سعر معطف شتوي كحلي إلى ₪85';
    const sensitiveBody = 'البائع أحمد خفّض سعر فستان سهرة أخضر إلى ₪120';

    const discoveryPreview = buildLockScreenPreview({
      category: 'discovery',
      titleAr: sensitiveTitle,
      bodyAr: sensitiveBody,
      lockScreenPrivateMode: true,
    });
    expect(discoveryPreview.lockScreenTitleAr).not.toContain('معطف');
    expect(discoveryPreview.lockScreenBodyAr).not.toContain('فستان');
    expect(discoveryPreview.lockScreenBodyAr).not.toContain('₪');
    expect(discoveryPreview.lockScreenBodyAr).not.toContain('أحمد');

    const payoutPreview = buildLockScreenPreview({
      category: 'payouts',
      titleAr: 'تم صرف دفعة بقيمة ₪450',
      bodyAr: 'تم تحويل ₪450 إلى حسابك',
      lockScreenPrivateMode: true,
    });
    expect(payoutPreview.lockScreenTitleAr).not.toContain('450');
    expect(payoutPreview.lockScreenBodyAr).not.toContain('₪');

    // Donations MUST stay strictly masked on lock screen even when lockScreenPrivateMode is false
    const donationPreview = buildLockScreenPreview({
      category: 'donations',
      titleAr: 'طلب تبرع من سارة لمعطف أطفال',
      bodyAr: 'سارة طلبت استلام التبرع الخاص بك',
      lockScreenPrivateMode: false,
    });
    expect(donationPreview.lockScreenTitleAr).not.toContain('تبرع');
    expect(donationPreview.lockScreenBodyAr).not.toContain('تبرع');
    expect(donationPreview.lockScreenBodyAr).not.toContain('سارة');
    expect(donationPreview.lockScreenBodyAr).not.toContain('معطف');
  });

  it('checks category preferences and price-drop thresholds', () => {
    const prefs = { ...DEFAULT_NOTIFICATION_PREFERENCES, discoveryEnabled: false };
    expect(isCategoryEnabled('discovery', prefs)).toBe(false);
    expect(isCategoryEnabled('orders', prefs)).toBe(true);
    expect(isCategoryEnabled('security', prefs)).toBe(true);

    expect(isQualifyingPriceDrop(10000, 8000)).toBe(true);
    expect(isQualifyingPriceDrop(10000, 10000)).toBe(false);
    expect(isQualifyingPriceDrop(10000, 0)).toBe(false);
    expect(computePriceDropPct(10000, 8000)).toBe(20);
  });

  it('computes daily digest delivery time in Asia/Hebron local time and respects quiet hours', () => {
    const baseDaily = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      digestMode: 'daily' as const,
      quietHoursEnabled: false,
    };

    // 06:00 UTC = 08:00 Asia/Hebron (before 09:00 local) -> same day 09:00 local (07:00 UTC)
    const beforeDigest = new Date('2026-12-10T06:00:00.000Z');
    const sameDayDeliver = new Date(computeDailyDigestDeliverAtIso(beforeDigest, baseDaily));
    expect(sameDayDeliver.toISOString()).toBe('2026-12-10T07:00:00.000Z');
    expect(getLocalMinutesInTimezone(sameDayDeliver)).toBe(DAILY_DIGEST_MINUTES_LOCAL);

    // 10:00 UTC = 12:00 Asia/Hebron (after 09:00 local) -> next day 09:00 local (07:00 UTC)
    const afterDigest = new Date('2026-12-10T10:00:00.000Z');
    const nextDayDeliver = new Date(computeDailyDigestDeliverAtIso(afterDigest, baseDaily));
    expect(nextDayDeliver.toISOString()).toBe('2026-12-11T07:00:00.000Z');
    expect(getLocalMinutesInTimezone(nextDayDeliver)).toBe(DAILY_DIGEST_MINUTES_LOCAL);

    // Quiet hours 22:00-07:00 do NOT overlap 09:00 -> still delivers at 09:00 local
    const standardQuiet = {
      ...baseDaily,
      quietHoursEnabled: true,
      quietStartMinutes: 22 * 60,
      quietEndMinutes: 7 * 60,
    };
    const lateNight = new Date('2026-12-10T21:30:00.000Z'); // 23:30 local
    const deliverWithStandardQuiet = new Date(computeDailyDigestDeliverAtIso(lateNight, standardQuiet));
    expect(deliverWithStandardQuiet.toISOString()).toBe('2026-12-11T07:00:00.000Z');
    expect(isWithinQuietHours(deliverWithStandardQuiet, standardQuiet)).toBe(false);

    // Quiet hours 22:00-11:00 OVERLAP 09:00 -> pushed past 11:00 local (09:01 UTC)
    const overlappingQuiet = {
      ...baseDaily,
      quietHoursEnabled: true,
      quietStartMinutes: 22 * 60,
      quietEndMinutes: 11 * 60,
    };
    const deliverAfterQuiet = new Date(computeDailyDigestDeliverAtIso(afterDigest, overlappingQuiet));
    expect(deliverAfterQuiet.getTime()).toBeGreaterThan(new Date('2026-12-11T09:00:00.000Z').getTime());
    expect(isWithinQuietHours(deliverAfterQuiet, overlappingQuiet)).toBe(false);
  });
});
