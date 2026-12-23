import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Money, type BadgeTone } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import { apiFetch } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

const OUTCOMES: Record<string, { label: string; tone: BadgeTone }> = {
  paid: { label: 'تم الدفع', tone: 'brand' },
  unpaid: { label: 'لم يتم الدفع', tone: 'accent' },
  unknown: { label: 'غير محسومة', tone: 'neutral' },
};

interface Review {
  id: string;
  entityId: string;
  operationId: string;
  actorId: string;
  evidence: string;
  reason: string;
  outcome: string;
  amountAgorot: number;
  receipt: string | null;
  createdAt: string;
}

function ReviewCard({ row }: { row: Review }) {
  const outcome = OUTCOMES[row.outcome] ?? OUTCOMES.unknown!;
  return (
    <article className="space-y-2 rounded-tile bg-sunken p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={outcome.tone}>{outcome.label}</Badge>
        <span className="text-subhead font-semibold text-ink">
          <Money agorot={row.amountAgorot} showDecimals />
        </span>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption">
        <dt className="text-ink-muted">التاريخ</dt>
        <dd className="m-0 text-ink">{formatPalestineDateTime(row.createdAt)}</dd>
        <dt className="text-ink-muted">المدير</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{row.actorId}</bdi></dd>
        <dt className="text-ink-muted">السجل</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{row.entityId}</bdi></dd>
        <dt className="text-ink-muted">العملية</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{row.operationId}</bdi></dd>
        <dt className="text-ink-muted">الدليل</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{row.evidence}</bdi></dd>
        <dt className="text-ink-muted">الإيصال</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{row.receipt ?? 'غير متوفر'}</bdi></dd>
      </dl>
      <p className="m-0 text-caption text-ink">{row.reason}</p>
    </article>
  );
}

export function PaymentHistory({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const audit = useQuery({
    queryKey: [...queryKeys.paymentHistory(), userId],
    enabled: open,
    queryFn: () => apiFetch<{ items: Review[] }>('/api/admin/payment-review/history'),
  });

  return (
    <div className="border-t border-line pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control text-start text-subhead font-semibold text-ink"
      >
        <span>
          سجل التحقق — آخر <bdi dir="ltr" className="tabular-nums">100</bdi> قرار
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-5 shrink-0 text-ink-muted transition-transform duration-200 ease-out-strong ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div id={panelId} hidden={!open} className="space-y-2 pt-2">
        <ErrorBanner message={audit.error?.message} />
        {audit.data?.items.length === 0 && <p className="m-0 text-caption text-ink-muted">لا توجد قرارات.</p>}
        {audit.data?.items.map((row) => <ReviewCard key={row.id} row={row} />)}
      </div>
    </div>
  );
}
