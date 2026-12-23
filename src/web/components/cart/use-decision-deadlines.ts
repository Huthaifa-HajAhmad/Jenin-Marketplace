import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { InspectionRecordDto } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** Inspection reports whose decision time ran out are shown as expired, and the list is refreshed once. */
export function useDecisionDeadlines(rawInspections: readonly InspectionRecordDto[], nowMs: number, userId: string | null) {
  const qc = useQueryClient();
  const expiredIds = rawInspections
    .filter((item) => item.status === 'report_ready' && item.decisionExpiresAt && Date.parse(item.decisionExpiresAt) <= nowMs)
    .map((item) => item.id);
  const expiredKey = expiredIds.join(',');
  useEffect(() => {
    if (expiredKey) void qc.invalidateQueries({ queryKey: queryKeys.buyerInspections(userId) });
  }, [expiredKey, qc, userId]);
  const inspections = rawInspections.map((item) => (expiredIds.includes(item.id) ? { ...item, status: 'expired' } : item));
  const hasDecisionTimer = inspections.some((item) => item.status === 'report_ready' && item.decisionExpiresAt);
  return { inspections, hasDecisionTimer };
}
