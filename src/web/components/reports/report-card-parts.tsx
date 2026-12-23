import type { ReactNode } from 'react';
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
    <bdi dir="ltr" className="font-semibold tabular-nums text-ink">
      {metric.ratePct}% ({metric.numerator} / {metric.denominator})
    </bdi>
  );
}

export function MetricRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 text-caption last:border-b-0">
      <span className="text-ink-muted">{label}</span>
      <span className="font-semibold tabular-nums text-ink">{children}</span>
    </div>
  );
}

/** The numbered report heading, such as "1. Commercial revenue". */
export function ReportTitle({ n, report }: { n: number; report: ReportKey }) {
  return (
    <h2 className="m-0 text-heading font-bold text-ink">
      {n}. {REPORT_TITLES_AR[report]}
    </h2>
  );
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
            {item.label}: <Digits>{item.value}</Digits>
          </Badge>
        ))}
      </div>
    </div>
  );
}
