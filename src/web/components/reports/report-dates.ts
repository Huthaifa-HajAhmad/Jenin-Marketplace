import { formatHebronDateYmd, hebronDayRangeToUtcIso } from '@domain/reports/types';
import { formatPalestineDate } from '@web/lib/formatters';

/** A Hebron calendar day (YYYY-MM-DD) moved by a number of days. */
export function shiftHebronYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  return formatHebronDateYmd(new Date(Date.UTC(y!, m! - 1, d! + deltaDays, 12, 0, 0)));
}

/** A Hebron calendar day (YYYY-MM-DD) written as an Arabic date, or unchanged if it is not a valid day. */
export function formatYmdArabic(ymd: string): string {
  try {
    return formatPalestineDate(hebronDayRangeToUtcIso(ymd).startIso);
  } catch {
    return ymd;
  }
}

export const PERIOD_PRESETS = ['all', 'today', '7d', '30d', 'month', 'custom'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** The from/to days for a quick period choice. Null for "custom", which keeps the typed dates. */
export function presetRange(preset: PeriodPreset, todayYmd: string): { from: string; to: string } | null {
  switch (preset) {
    case 'all':
      return { from: '', to: '' };
    case 'custom':
      return null;
    case 'today':
      return { from: todayYmd, to: todayYmd };
    case '7d':
      return { from: shiftHebronYmd(todayYmd, -6), to: todayYmd };
    case '30d':
      return { from: shiftHebronYmd(todayYmd, -29), to: todayYmd };
    case 'month':
      return { from: `${todayYmd.slice(0, 8)}01`, to: todayYmd };
  }
}

/** One Arabic line describing the chosen period, or null when no date is set. */
export function periodSummary(fromDate: string, toDate: string): string | null {
  if (fromDate && toDate) {
    return fromDate === toDate
      ? `الفترة المحددة: ${formatYmdArabic(fromDate)}`
      : `الفترة المحددة: ${formatYmdArabic(fromDate)} — ${formatYmdArabic(toDate)}`;
  }
  if (fromDate) return `من تاريخ: ${formatYmdArabic(fromDate)}`;
  return toDate ? `حتى تاريخ: ${formatYmdArabic(toDate)}` : null;
}
