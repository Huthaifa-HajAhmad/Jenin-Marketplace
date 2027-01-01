import { REPORT_KEYS, REPORT_TITLES_AR, type ReportKey } from '@domain/reports/types';
import { Digits } from '@web/components/reports/report-card-parts';
import { periodSummary, type PeriodPreset } from '@web/components/reports/report-dates';
import type { ReportPeriod } from '@web/components/reports/use-reports-page';
import { Button, Field, Input, Segmented } from '@web/components/ui';

const PRESET_OPTIONS: Array<{ value: PeriodPreset; label: string }> = [
  { value: 'all', label: 'الكل' },
  { value: 'today', label: 'اليوم' },
  { value: '7d', label: '7 أيام' },
  { value: '30d', label: '30 يوماً' },
  { value: 'month', label: 'هذا الشهر' },
  { value: 'custom', label: 'مخصص' },
];

function CustomDates({ period }: { period: ReportPeriod }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-lg">
      <Field label="من تاريخ">
        {(control) => (
          <Input {...control} type="date" dir="ltr" value={period.fromDate} onChange={(e) => period.setFromDate(e.target.value)} />
        )}
      </Field>
      <Field label="إلى تاريخ">
        {(control) => (
          <Input {...control} type="date" dir="ltr" value={period.toDate} onChange={(e) => period.setToDate(e.target.value)} />
        )}
      </Field>
    </div>
  );
}

/** Quick period choices, custom dates, and a line that says which period is shown. */
export function PeriodFilter({ period }: { period: ReportPeriod }) {
  const summary = periodSummary(period.fromDate, period.toDate);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented<PeriodPreset>
          mode="toggle"
          label="نطاق الفترة الزمنية"
          value={period.preset}
          onChange={period.changePreset}
          options={PRESET_OPTIONS}
        />
        {(period.fromDate || period.toDate) && (
          <Button variant="ghost" size="sm" onClick={() => period.changePreset('all')}>
            إعادة تعيين الفترة
          </Button>
        )}
      </div>
      {period.preset === 'custom' && <CustomDates period={period} />}
      {summary && <p className="text-caption font-medium text-ink-muted">{summary}</p>}
    </div>
  );
}

function chipClass(pressed: boolean) {
  return `inline-flex h-11 shrink-0 snap-start items-center rounded-full px-3.5 text-caption font-semibold whitespace-nowrap transition-colors duration-150 lg:h-9 ${
    pressed ? 'bg-brand text-canvas' : 'bg-sunken text-ink-muted hover:bg-line hover:text-ink'
  }`;
}

/** Chips that show all nine reports or only one of them. */
export function ReportPicker({ selected, onSelect }: { selected: ReportKey | 'all'; onSelect: (key: ReportKey | 'all') => void }) {
  return (
    <div
      role="group"
      aria-label="تصفية التقارير"
      className="-mx-card-pad flex snap-x gap-related overflow-x-auto px-card-pad pb-tight [scroll-padding-inline:var(--spacing-card-pad)] [scrollbar-width:none] sm:-mx-section sm:px-section lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0"
    >
      <button type="button" aria-pressed={selected === 'all'} onClick={() => onSelect('all')} className={chipClass(selected === 'all')}>
        عرض الكل (<Digits>9</Digits>)
      </button>
      {REPORT_KEYS.map((key) => (
        <button key={key} type="button" aria-pressed={selected === key} onClick={() => onSelect(key)} className={chipClass(selected === key)}>
          {REPORT_TITLES_AR[key]}
        </button>
      ))}
    </div>
  );
}
