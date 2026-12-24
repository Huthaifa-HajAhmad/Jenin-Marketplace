import { Fragment, type ReactNode } from 'react';
import type { RatioMetric, ReportKey } from '@domain/reports/types';
import { REPORT_TITLES_AR } from '@domain/reports/types';
import { Badge, type BadgeTone } from '@web/components/ui';

/** Numbers stay left-to-right with even-width digits inside Arabic text. */
export function Digits({ children }: { children: ReactNode }) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {children}
    </bdi>
  );
}

export function RatioText({ metric }: { metric: RatioMetric }) {
  return (
    <span className="font-semibold text-ink">
      <Digits>{metric.ratePct}%</Digits> (<Digits>{metric.numerator}</Digits> من <Digits>{metric.denominator}</Digits>)
    </span>
  );
}

/** Counts under a label such as "open / closed". Each number is isolated, so the row reads right to left like its label. */
export function Counts({ values }: { values: readonly number[] }) {
  return values.map((value, index) => (
    <Fragment key={index}>
      {index > 0 && ' / '}
      <Digits>{value}</Digits>
    </Fragment>
  ));
}

export function MetricRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 text-caption last:border-b-0">
      <span className="text-ink-muted">{label}</span>
      <span className="font-semibold tabular-nums text-ink">{children}</span>
    </div>
  );
}

export function ReportTitle({ report }: { report: ReportKey }) {
  return <h2 className="text-heading font-bold text-ink">{REPORT_TITLES_AR[report]}</h2>;
}

/** Hours with the Arabic unit, or a "not available yet" note when there is no data. */
export function HoursOrNone({ hours }: { hours: number | null }) {
  if (hours === null) return 'غير متوفر بعد';
  return (
    <>
      <Digits>{hours}</Digits> ساعة
    </>
  );
}

/** A titled row of badges, one per group, such as disputes by reason. */
export function BreakdownBadges({
  title,
  tone,
  items,
}: {
  title: string;
  tone: BadgeTone;
  items: Array<{ key: string; label: string; value: ReactNode }>;
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5 border-t border-line pt-2.5">
      <div className="text-caption font-semibold text-ink">{title}</div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Badge key={item.key} tone={tone}>
            {item.label}: {item.value}
          </Badge>
        ))}
      </div>
    </div>
  );
}
