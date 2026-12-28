import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { formatHebronDateYmd, REPORT_KEYS, type ReportKey } from '@domain/reports/types';
import { PERIOD_PRESETS, presetRange, type PeriodPreset } from '@web/components/reports/report-dates';
import type { OwnerHourPayload } from '@web/components/reports/use-owner-hour-form';
import { queryKeys } from '@web/lib/query-keys';
import { createOwnerHourApi, deleteOwnerHourApi, fetchOwnerHours, fetchStaffReports } from '@web/lib/report-api';
import { useAccount } from '@web/lib/use-account';

/** The chosen period: synced to the URL so filtered reports can be shared or reloaded. */
function usePeriod() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawPreset = searchParams.get('preset');
  const preset: PeriodPreset = rawPreset && (PERIOD_PRESETS as readonly string[]).includes(rawPreset)
    ? (rawPreset as PeriodPreset)
    : 'all';
  const fromDate = searchParams.get('from') ?? '';
  const toDate = searchParams.get('to') ?? '';
  const patchParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setSearchParams(next, { replace: true });
  };
  const changePreset = (nextPreset: PeriodPreset) => {
    const range = presetRange(nextPreset, formatHebronDateYmd(new Date()));
    if (!range) {
      patchParams({ preset: nextPreset === 'all' ? '' : nextPreset });
      return;
    }
    patchParams({ preset: nextPreset === 'all' ? '' : nextPreset, from: range.from, to: range.to });
  };
  return {
    preset,
    fromDate,
    setFromDate: (v: string) => patchParams({ preset: 'custom', from: v }),
    toDate,
    setToDate: (v: string) => patchParams({ preset: 'custom', to: v }),
    changePreset,
  };
}

export type ReportPeriod = ReturnType<typeof usePeriod>;

/** Adding and deleting owner-hours entries, with the success or error line they leave behind. */
function useOwnerHourMutations() {
  const qc = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const succeed = (message: string) => {
    setErrorMsg(null);
    setNotice(message);
    void qc.invalidateQueries({ queryKey: ['owner-hours'] });
    void qc.invalidateQueries({ queryKey: ['staff-reports'] });
  };
  const fail = (err: Error) => {
    setNotice(null);
    setErrorMsg(err.message);
  };
  const createHour = useMutation({
    mutationFn: (payload: OwnerHourPayload) => createOwnerHourApi(payload),
    onSuccess: () => succeed('تم تسجيل ساعات العمل والمصاريف وتحديث العائد بالساعة.'),
    onError: fail,
  });
  const deleteHour = useMutation({
    mutationFn: (entryId: string) => deleteOwnerHourApi(entryId),
    onSuccess: () => succeed('تم حذف سجل الساعات وتحديث التقرير.'),
    onError: fail,
  });
  return { notice, errorMsg, createHour, deleteHour };
}

/** All state of the staff reports page: access, period, report filter, data and owner-hours actions. */
export function useReportsPage() {
  const { me, user, userId, isStaff } = useAccount();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const period = usePeriod();
  const rawReport = searchParams.get('report');
  const selectedReport: ReportKey | 'all' = rawReport && (REPORT_KEYS as readonly string[]).includes(rawReport)
    ? (rawReport as ReportKey)
    : 'all';
  const setSelectedReport = (nextReport: ReportKey | 'all') => {
    const next = new URLSearchParams(searchParams);
    if (nextReport === 'all') next.delete('report');
    else next.set('report', nextReport);
    setSearchParams(next, { replace: true });
  };
  const periodParams = { from: period.fromDate || undefined, to: period.toDate || undefined };

  const reports = useQuery({
    queryKey: queryKeys.staffReports(userId, periodParams.from ?? '', periodParams.to ?? ''),
    queryFn: () => fetchStaffReports(periodParams),
    enabled: isStaff,
  });
  const hours = useQuery({
    queryKey: queryKeys.ownerHours(userId, periodParams.from ?? '', periodParams.to ?? ''),
    queryFn: () => fetchOwnerHours(periodParams),
    enabled: isAdmin,
  });
  const ownerHours = useOwnerHourMutations();
  return { me, isStaff, isAdmin, period, selectedReport, setSelectedReport, reports, hours, ...ownerHours };
}

export type ReportsPageState = ReturnType<typeof useReportsPage>;
