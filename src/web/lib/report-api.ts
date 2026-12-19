import type {
  OwnerHourCategory,
  OwnerHourEntryDto,
  ReportPeriod,
  StaffReportsBundle,
} from '@domain/reports/types';

async function reportApiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطأ غير متوقع (${res.status})`);
  }
  return data;
}

function buildPeriodQuery(from?: string, to?: string): string {
  const sp = new URLSearchParams();
  if (from?.trim()) sp.set('from', from.trim());
  if (to?.trim()) sp.set('to', to.trim());
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function fetchStaffReports(params?: { from?: string; to?: string }) {
  return reportApiFetch<StaffReportsBundle>(
    `/api/admin/staff-reports${buildPeriodQuery(params?.from, params?.to)}`,
  );
}

export function fetchOwnerHours(params?: { from?: string; to?: string }) {
  return reportApiFetch<{ period: ReportPeriod; entries: OwnerHourEntryDto[] }>(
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
  return reportApiFetch<{ entry: OwnerHourEntryDto }>('/api/admin/owner-hours', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerHourApi(entryId: string) {
  return reportApiFetch<{ ok: boolean }>(
    `/api/admin/owner-hours/${encodeURIComponent(entryId)}`,
    { method: 'DELETE' },
  );
}
