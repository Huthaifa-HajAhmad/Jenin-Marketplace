import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatHebronDateYmd, type ReportKey } from '@domain/reports/types';
import { presetRange, type PeriodPreset } from '@web/components/reports/report-dates';
import type { OwnerHourPayload } from '@web/components/reports/use-owner-hour-form';
import { queryKeys } from '@web/lib/query-keys';
import { createOwnerHourApi, deleteOwnerHourApi, fetchOwnerHours, fetchStaffReports } from '@web/lib/report-api';
import { useAccount } from '@web/lib/use-account';

/** The chosen period: a quick choice, or two typed dates when "custom" is picked. */
function usePeriod() {
  const [preset, setPreset] = useState<PeriodPreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const changePreset = (nextPreset: PeriodPreset) => {
    setPreset(nextPreset);
    const range = presetRange(nextPreset, formatHebronDateYmd(new Date()));
    if (!range) return;
    setFromDate(range.from);
    setToDate(range.to);
  };
  return { preset, fromDate, setFromDate, toDate, setToDate, changePreset };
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
  const { me, userId, isStaff } = useAccount();
  const period = usePeriod();
  const [selectedReport, setSelectedReport] = useState<ReportKey | 'all'>('all');
  const periodParams = { from: period.fromDate || undefined, to: period.toDate || undefined };

  const reports = useQuery({
    queryKey: queryKeys.staffReports(userId, periodParams.from ?? '', periodParams.to ?? ''),
    queryFn: () => fetchStaffReports(periodParams),
    enabled: isStaff,
  });
  const hours = useQuery({
    queryKey: queryKeys.ownerHours(userId, periodParams.from ?? '', periodParams.to ?? ''),
    queryFn: () => fetchOwnerHours(periodParams),
    enabled: isStaff,
  });
  const ownerHours = useOwnerHourMutations();
  return { me, isStaff, period, selectedReport, setSelectedReport, reports, hours, ...ownerHours };
}

export type ReportsPageState = ReturnType<typeof useReportsPage>;
