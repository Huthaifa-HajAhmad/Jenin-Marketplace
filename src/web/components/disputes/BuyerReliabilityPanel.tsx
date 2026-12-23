import { ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  BUYER_RELIABILITY_EVENT_LABELS_AR,
  BUYER_RELIABILITY_EVENT_TYPES,
  type BuyerReliabilityEventType,
} from '@domain/disputes/rules';
import type { ReliabilityNote } from '@web/components/disputes/use-staff-actions';
import { Badge, Button, Input, Select } from '@web/components/ui';
import type { BuyerReliabilityViewDto } from '@web/lib/disputes-api';

type Summary = BuyerReliabilityViewDto['summary'];

function ReliabilityHeader({ summary }: { summary: Summary }) {
  const normal = summary.tier === 'normal';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-subhead font-bold text-ink">
        {normal ? (
          <ShieldCheck className="size-4 text-brand" aria-hidden="true" />
        ) : (
          <ShieldAlert className="size-4 text-accent" aria-hidden="true" />
        )}
        <span>سجل موثوقية المشتري الخاص (للإدارة فقط)</span>
      </div>
      <Badge tone={normal ? 'brand' : 'accent'}>{summary.tierLabelAr}</Badge>
    </div>
  );
}

function ReliabilityCounts({ summary }: { summary: Summary }) {
  return (
    <div className="grid grid-cols-1 gap-2 text-caption text-ink-muted sm:grid-cols-2">
      <div>
        رفض غير مبرّر / عدم حضور (
        <bdi dir="ltr" className="tabular-nums">
          90
        </bdi>{' '}
        يوماً):{' '}
        <strong className="text-ink">
          <bdi dir="ltr" className="tabular-nums">
            {summary.unjustifiedCount90d}
          </bdi>
        </strong>
      </div>
      <div>
        رفض مبرّر (لا يؤثر على الموثوقية):{' '}
        <strong className="text-brand">
          <bdi dir="ltr" className="tabular-nums">
            {summary.justifiedCount90d}
          </bdi>
        </strong>
      </div>
    </div>
  );
}

/** Staff-only: the buyer's private reliability record and a form to add an event to it. */
export function BuyerReliabilityPanel({ summary, note }: { summary: Summary; note: ReliabilityNote }) {
  return (
    <div className="space-y-3 rounded-tile bg-sunken p-4">
      <ReliabilityHeader summary={summary} />
      <ReliabilityCounts summary={summary} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          aria-label="نوع واقعة الموثوقية"
          value={note.eventType}
          onChange={(e) => note.setEventType(e.target.value as BuyerReliabilityEventType)}
        >
          {BUYER_RELIABILITY_EVENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {BUYER_RELIABILITY_EVENT_LABELS_AR[t]}
            </option>
          ))}
        </Select>
        <Input
          type="text"
          aria-label="ملاحظات سجل الموثوقية"
          value={note.notes}
          onChange={(e) => note.setNotes(e.target.value)}
          placeholder="ملاحظة التوثيق (مثال: عيب غير معلن من البائع)"
        />
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={note.notes.trim().length < 4 || note.mutation.isPending}
        onClick={() => note.mutation.mutate()}
        fullWidthOnMobile
      >
        {note.mutation.isPending ? 'جارٍ التوثيق...' : 'توثيق واقعة الموثوقية'}
      </Button>
    </div>
  );
}
