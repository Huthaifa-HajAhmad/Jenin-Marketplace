import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, BarChart3, CheckCircle2, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  REPORT_KEYS,
  REPORT_TITLES_AR,
  type OwnerHourCategory,
  type ReportKey,
} from '@domain/reports/types';
import { OwnerHoursSection } from '@web/components/reports/OwnerHoursSection';
import { ReportCardsGrid } from '@web/components/reports/ReportCardsGrid';
import { fetchMe } from '@web/lib/api';
import {
  createOwnerHourApi,
  deleteOwnerHourApi,
  fetchOwnerHours,
  fetchStaffReports,
} from '@web/lib/report-api';

export function ReportsPage() {
  const qc = useQueryClient();
  const { data: meData, isLoading: meLoading } = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  });

  const user = meData?.user ?? null;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedReport, setSelectedReport] = useState<ReportKey | 'all'>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const periodParams = {
    from: fromDate || undefined,
    to: toDate || undefined,
  };

  const {
    data: bundle,
    isLoading: reportsLoading,
    error: reportsError,
  } = useQuery({
    queryKey: ['staff-reports', periodParams.from ?? '', periodParams.to ?? ''],
    queryFn: () => fetchStaffReports(periodParams),
    enabled: isStaff,
  });

  const { data: hoursData } = useQuery({
    queryKey: ['owner-hours', periodParams.from ?? '', periodParams.to ?? ''],
    queryFn: () => fetchOwnerHours(periodParams),
    enabled: isStaff,
  });

  const createHourMutation = useMutation({
    mutationFn: (payload: {
      workDate: string;
      category: OwnerHourCategory;
      durationMinutes: number;
      expenseAgorot: number;
      notesAr?: string;
    }) => createOwnerHourApi(payload),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم تسجيل ساعات العمل والمصاريف وتحديث العائد بالساعة.');
      qc.invalidateQueries({ queryKey: ['owner-hours'] });
      qc.invalidateQueries({ queryKey: ['staff-reports'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const deleteHourMutation = useMutation({
    mutationFn: (entryId: string) => deleteOwnerHourApi(entryId),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم حذف سجل الساعات وتحديث التقرير.');
      qc.invalidateQueries({ queryKey: ['owner-hours'] });
      qc.invalidateQueries({ queryKey: ['staff-reports'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  if (meLoading) {
    return <p className="text-sm text-[#4c5750]">جاري التحقق من صلاحيات الإدارة...</p>;
  }

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>التقارير التشغيلية والمالية للإدارة</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">
          هذه الصفحة مخصصة لفريق الإدارة والمالك فقط لمتابعة التقارير التسعة وساعات التشغيل.
        </p>
        <Link
          to="/auth"
          className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline"
        >
          تسجيل الدخول بحساب الإدارة
        </Link>
      </div>
    );
  }

  const showOwnerHours = selectedReport === 'all' || selectedReport === 'owner_time_capacity';

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
          <h1 className="m-0 text-2xl font-bold text-[#1b211d]">
            لوحة التقارير الإدارية التسعة وساعات المالك
          </h1>
        </div>
        <span className="rounded-full border border-[#e4dfd4] bg-[#ffffff] px-3 py-1 text-xs text-[#4c5750]">
          أرقام أولية مع نسب مئوية • خصوصية التبرعات محمية بالكامل
        </span>
      </div>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-[#4c5750]">
            <span>من تاريخ</span>
            <input
              type="date"
              aria-label="من تاريخ"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 block rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
          <label className="text-xs text-[#4c5750]">
            <span>إلى تاريخ</span>
            <input
              type="date"
              aria-label="إلى تاريخ"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 block rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="rounded-lg border border-[#e4dfd4] bg-[#faf8f4] px-3 py-1.5 text-xs font-semibold text-[#1b211d]"
            >
              إعادة تعيين الفترة
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedReport('all')}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              selectedReport === 'all'
                ? 'bg-[#295b42] text-white'
                : 'border border-[#e4dfd4] bg-[#faf8f4] text-[#4c5750]'
            }`}
          >
            عرض الكل (9)
          </button>
          {REPORT_KEYS.map((key, idx) => (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedReport(key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                selectedReport === key
                  ? 'bg-[#295b42] text-white'
                  : 'border border-[#e4dfd4] bg-[#faf8f4] text-[#4c5750]'
              }`}
            >
              {idx + 1}. {REPORT_TITLES_AR[key]}
            </button>
          ))}
        </div>
      </section>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs text-[#295b42]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {(errorMsg || reportsError) && (
        <div className="flex items-center gap-2 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg || (reportsError as Error).message}</span>
        </div>
      )}

      {reportsLoading || !bundle ? (
        <p className="text-sm text-[#4c5750]">جاري تحميل التقارير التشغيلية...</p>
      ) : (
        <>
          <ReportCardsGrid reports={bundle.reports} selectedReport={selectedReport} />
          {showOwnerHours && (
            <OwnerHoursSection
              report={bundle.reports.owner_time_capacity}
              entries={hoursData?.entries ?? []}
              isSubmitting={createHourMutation.isPending}
              isDeletingId={deleteHourMutation.isPending ? deleteHourMutation.variables ?? null : null}
              onCreateEntry={(payload) => createHourMutation.mutate(payload)}
              onDeleteEntry={(entryId) => deleteHourMutation.mutate(entryId)}
            />
          )}
        </>
      )}
    </div>
  );
}
