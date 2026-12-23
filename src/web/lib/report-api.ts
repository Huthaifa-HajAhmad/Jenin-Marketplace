import type {
  OwnerHourCategory,
  OwnerHourEntryDto,
  ReportPeriod,
  StaffReportsBundle,
} from '@domain/reports/types';
import { apiFetch } from '@web/lib/http';

function buildPeriodQuery(from?: string, to?: string): string {
  const sp = new URLSearchParams();
  if (from?.trim()) sp.set('from', from.trim());
  if (to?.trim()) sp.set('to', to.trim());
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function fetchStaffReports(params?: { from?: string; to?: string }) {
  return apiFetch<StaffReportsBundle>(
    `/api/admin/staff-reports${buildPeriodQuery(params?.from, params?.to)}`,
  );
}

export function fetchOwnerHours(params?: { from?: string; to?: string }) {
  return apiFetch<{ period: ReportPeriod; entries: OwnerHourEntryDto[] }>(
    `/api/admin/owner-hours${buildPeriodQuery(params?.from, params?.to)}`,
  );
}

export function createOwnerHourApi(payload: {
  workDate: string;
  category: OwnerHourCategory;
  durationMinutes: number;
  expenseAgorot?: number;
  notesAr?: string;
}) {
  return apiFetch<{ entry: OwnerHourEntryDto }>('/api/admin/owner-hours', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerHourApi(entryId: string) {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/owner-hours/${encodeURIComponent(entryId)}`,
    { method: 'DELETE' },
  );
}
