import { describe, expect, it } from 'vitest';
import {
  buildRatioMetric,
  computeHourlyEarningsAgorot,
  computeRatePct,
  normalizeReportPeriod,
  OWNER_HOUR_CATEGORIES,
  OWNER_HOUR_CATEGORY_LABELS_AR,
  REPORT_KEYS,
  REPORT_TITLES_AR,
} from '../../src/domain/reports/types';

describe('DV-05C report domain rules', () => {
  it('defines all 9 distinct staff report keys with Arabic titles', () => {
    expect(REPORT_KEYS).toHaveLength(9);
    expect(new Set(REPORT_KEYS).size).toBe(9);
    for (const key of REPORT_KEYS) {
      expect(REPORT_TITLES_AR[key].length).toBeGreaterThan(4);
    }
  });

  it('defines Arabic labels for every owner hours category', () => {
    expect(OWNER_HOUR_CATEGORIES.length).toBeGreaterThanOrEqual(7);
    for (const cat of OWNER_HOUR_CATEGORIES) {
      expect(OWNER_HOUR_CATEGORY_LABELS_AR[cat].length).toBeGreaterThan(3);
    }
  });

  it('computes rounded percentages and ratio metrics safely on zero denominators', () => {
    expect(computeRatePct(0, 0)).toBe(0);
    expect(computeRatePct(3, 0)).toBe(0);
    expect(computeRatePct(1, 3)).toBe(33.3);
    expect(computeRatePct(19, 20)).toBe(95);
    expect(buildRatioMetric(2, 5)).toEqual({
      numerator: 2,
      denominator: 5,
      ratePct: 40,
    });
  });

  it('computes hourly earnings in agorot and handles zero or negative income', () => {
    expect(computeHourlyEarningsAgorot(10000, 0)).toBeNull();
    expect(computeHourlyEarningsAgorot(10000, 120)).toBe(5000);
    expect(computeHourlyEarningsAgorot(7500, 90)).toBe(5000);
    expect(computeHourlyEarningsAgorot(-3000, 60)).toBe(-3000);
  });

  it('normalizes YYYY-MM-DD report period boundaries into Asia/Hebron UTC ISO bounds', () => {
    expect(normalizeReportPeriod('2026-12-01', '2026-12-31')).toEqual({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      fromIso: '2026-11-30T22:00:00.000Z',
      toIso: '2026-12-31T21:59:59.999Z',
    });
    expect(normalizeReportPeriod(undefined, undefined)).toEqual({
      fromDate: null,
      toDate: null,
      fromIso: null,
      toIso: null,
    });
  });
});
