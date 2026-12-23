import { describe, expect, it } from 'vitest';
import type { StaffReportsBundle } from '../../src/domain/reports/types';
import { hasReportActivity } from '../../src/web/components/reports/report-activity';

type Reports = StaffReportsBundle['reports'];

function cashReport(cashVarianceAgorot: number): Reports {
  const cash = { cashEventsCount: 0, expectedCashAgorot: 0, actualCashAgorot: 0, cashVarianceAgorot, settlements: { totalCount: 0 } };
  return { cash_settlement_reconciliation: cash } as unknown as Reports;
}

describe('hasReportActivity', () => {
  it('never hides a cash report that has missing or extra cash', () => {
    expect(hasReportActivity('cash_settlement_reconciliation', cashReport(-500))).toBe(true);
    expect(hasReportActivity('cash_settlement_reconciliation', cashReport(0))).toBe(false);
  });
});
