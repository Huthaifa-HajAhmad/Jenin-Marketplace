import { useState } from 'react';
import { Clock, Trash2 } from 'lucide-react';
import {
  OWNER_HOUR_CATEGORIES,
  OWNER_HOUR_CATEGORY_LABELS_AR,
  REPORT_TITLES_AR,
  type OwnerHourCategory,
  type OwnerHourEntryDto,
  type OwnerTimeCapacityReport,
} from '@domain/reports/types';
import { Money } from '@web/components/Badges';

interface OwnerHoursSectionProps {
  report: OwnerTimeCapacityReport;
  entries: OwnerHourEntryDto[];
  isSubmitting: boolean;
  isDeletingId: string | null;
  onCreateEntry: (payload: {
    workDate: string;
    category: OwnerHourCategory;
    durationMinutes: number;
    expenseAgorot: number;
    notesAr?: string;
  }) => void;
  onDeleteEntry: (entryId: string) => void;
}

export function OwnerHoursSection({
  report,
  entries,
  isSubmitting,
  isDeletingId,
  onCreateEntry,
  onDeleteEntry,
}: OwnerHoursSectionProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [workDate, setWorkDate] = useState(todayIso);
  const [category, setCategory] = useState<OwnerHourCategory>('intake_inspection');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [expenseShekels, setExpenseShekels] = useState('0');
  const [notesAr, setNotesAr] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const mins = Math.max(1, Math.round(Number(durationMinutes) || 0));
    const expAgorot = Math.max(0, Math.round((Number(expenseShekels) || 0) * 100));
    onCreateEntry({
      workDate,
      category,
      durationMinutes: mins,
      expenseAgorot: expAgorot,
      notesAr: notesAr.trim() || undefined,
    });
    setNotesAr('');
    setExpenseShekels('0');
  }

  return (
    <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-[#295b42]" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            8. {REPORT_TITLES_AR.owner_time_capacity}
          </h2>
        </div>
        <span className="text-xs text-[#4c5750]">
          يُفصل وقت التطوير التطوعي عن ساعات عمل المالك التشغيلية
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-[#faf8f4] p-3">
          <div className="text-[11px] text-[#4c5750]">ساعات المالك التشغيلية</div>
          <div className="mt-1 text-lg font-bold text-[#1b211d]">{report.ownerHours} ساعة</div>
        </div>
        <div className="rounded-xl bg-[#faf8f4] p-3">
          <div className="text-[11px] text-[#4c5750]">الدخل التشغيلي الصافي</div>
          <div className="mt-1 text-lg font-bold text-[#295b42]">
            <Money agorot={report.operatingIncomeAgorot} />
          </div>
        </div>
        <div className="rounded-xl bg-[#faf8f4] p-3">
          <div className="text-[11px] text-[#4c5750]">العائد لكل ساعة مالك</div>
          <div className="mt-1 text-lg font-bold text-[#1b211d]">
            {report.earningsPerOwnerHourAgorot !== null ? (
              <Money agorot={report.earningsPerOwnerHourAgorot} />
            ) : (
              'غير محسوب'
            )}
          </div>
        </div>
        <div className="rounded-xl bg-[#faf8f4] p-3">
          <div className="text-[11px] text-[#4c5750]">ساعات التطوير التطوعي</div>
          <div className="mt-1 text-lg font-bold text-[#4c5750]">{report.volunteerDevHours} ساعة</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3">
        <h3 className="m-0 text-sm font-bold text-[#1b211d]">تسجيل ساعات عمل المالك والمصاريف</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-xs text-[#4c5750]">
            <span>تاريخ العمل</span>
            <input
              type="date"
              required
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
          <label className="block text-xs text-[#4c5750]">
            <span>نوع النشاط</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as OwnerHourCategory)}
              className="mt-1 w-full rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            >
              {OWNER_HOUR_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {OWNER_HOUR_CATEGORY_LABELS_AR[cat]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-[#4c5750]">
            <span>المدة (بالدقائق)</span>
            <input
              type="number"
              min={1}
              max={1440}
              required
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
          <label className="block text-xs text-[#4c5750]">
            <span>المصاريف التشغيلية (شيكل)</span>
            <input
              type="number"
              min={0}
              step="0.5"
              value={expenseShekels}
              onChange={(e) => setExpenseShekels(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs text-[#4c5750]">
            <span>ملاحظة تشغيلية (اختياري)</span>
            <input
              type="text"
              placeholder="مثال: فحص 4 قطع وتصوير مخزون بالنيابة"
              value={notesAr}
              onChange={(e) => setNotesAr(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6d0c4] bg-white px-2.5 py-1.5 text-sm text-[#1b211d]"
            />
          </label>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {isSubmitting ? 'جاري الحفظ...' : 'تسجيل الساعات'}
          </button>
        </div>
      </form>

      <div className="space-y-2">
        <h3 className="m-0 text-sm font-bold text-[#1b211d]">سجل الساعات المسجّلة ({entries.length})</h3>
        {entries.length === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد ساعات مسجّلة في هذه الفترة بعد.</p>
        ) : (
          <div className="divide-y divide-[#f0ece3] rounded-xl border border-[#e4dfd4]">
            {entries.map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#1b211d]">
                    {entry.workDate} — {OWNER_HOUR_CATEGORY_LABELS_AR[entry.category]}
                  </div>
                  {entry.notesAr && <div className="text-[#4c5750]">{entry.notesAr}</div>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-[#1b211d]">{entry.durationMinutes} دقيقة</span>
                  {entry.expenseAgorot > 0 && (
                    <span className="text-(--accent-terracotta)">
                      مصروف: <Money agorot={entry.expenseAgorot} />
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`حذف سجل ${entry.workDate}`}
                    disabled={isDeletingId === entry.id}
                    onClick={() => onDeleteEntry(entry.id)}
                    className="rounded-lg border border-[#e4dfd4] p-1 text-(--accent-terracotta) hover:bg-[#fceee8] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
