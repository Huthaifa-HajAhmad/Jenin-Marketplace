import { Scale } from 'lucide-react';
import { DISPUTE_REASON_LABELS_AR, DISPUTE_STATUSES, DISPUTE_STATUS_LABELS_AR } from '@domain/disputes/rules';
import { InlineError } from '@web/components/InlineMessages';
import type { DisputePageState } from '@web/components/disputes/use-dispute-page';
import { Badge, Card, EmptyState, Money, Segmented, Select } from '@web/components/ui';
import type { DisputeCaseDto } from '@web/lib/disputes-api';
import { shortReference } from '@web/lib/formatters';

type PageProps = { page: DisputePageState };

function CaseCount({ count }: { count: number | undefined }) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {count ?? 0}
    </bdi>
  );
}

/** Staff switch between their own cases and every case; other users only see their own. */
function CaseScope({ page }: PageProps) {
  const mineCount = page.lists.mine.data?.items.length;
  if (!page.isStaff) {
    return (
      <h2 className="text-heading font-bold text-ink">
        قضاياي الخاصة (
        <CaseCount count={mineCount} />
        )
      </h2>
    );
  }
  return (
    <Segmented
      mode="tabs"
      label="نطاق القضايا"
      value={page.viewTab}
      onChange={page.changeTab}
      options={[
        { value: 'mine', label: <>قضاياي الخاصة (<CaseCount count={mineCount} />)</> },
        { value: 'staff', label: <>قضايا الإدارة (<CaseCount count={page.lists.staff.data?.items.length} />)</> },
      ]}
    />
  );
}

function StatusFilter({ page }: PageProps) {
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <label htmlFor="dispute-status-filter" className="text-caption font-medium text-ink-muted">
        تصفية الحالة
      </label>
      <Select
        id="dispute-status-filter"
        value={page.statusFilter}
        onChange={(e) => page.changeStatusFilter(e.target.value)}
        wrapperClassName="min-w-[min(11rem,100%)] max-w-full"
      >
        <option value="all">جميع الحالات</option>
        {DISPUTE_STATUSES.map((st) => (
          <option key={st} value={st}>
            {DISPUTE_STATUS_LABELS_AR[st]}
          </option>
        ))}
      </Select>
    </div>
  );
}

function CaseListItem({ dispute: d, selected, onSelect }: { dispute: DisputeCaseDto; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-card p-4 text-start transition-[background-color,box-shadow] duration-150 ${
        selected ? 'bg-surface shadow-raised ring-2 ring-brand' : 'bg-surface shadow-card hover:bg-sunken/50'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-subhead font-bold text-ink">
          {d.primaryTitleAr ?? (
            <>
              طلب{' '}
              <bdi dir="ltr" className="tabular-nums">
                {shortReference(d.orderId)}
              </bdi>
            </>
          )}
        </div>
        <span className="shrink-0 rounded-full bg-sunken px-2.5 py-0.5 text-caption font-semibold text-ink">
          <Money agorot={d.disputedAmountAgorot} showDecimals />
        </span>
      </div>
      <div className="mt-1 text-caption text-ink-muted">{DISPUTE_REASON_LABELS_AR[d.reason]}</div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Badge tone="brand">{DISPUTE_STATUS_LABELS_AR[d.status]}</Badge>
        {d.holdActive && <Badge tone="accent">التسوية معلّقة</Badge>}
      </div>
    </button>
  );
}

function CaseList({ page }: PageProps) {
  const list = page.viewTab === 'staff' ? page.lists.staff : page.lists.mine;
  if (list.isLoading) {
    return (
      <p role="status" className="text-body text-ink-muted">
        جارٍ تحميل القضايا...
      </p>
    );
  }
  if (list.isError) return <InlineError>{(list.error as Error).message}</InlineError>;
  if (page.activeList.length === 0) {
    return (
      <Card>
        <EmptyState icon={Scale} title="لا توجد قضايا في هذه القائمة حالياً" headingLevel={3} />
      </Card>
    );
  }
  return page.activeList.map((d) => (
    <CaseListItem
      key={d.id}
      dispute={d}
      selected={d.id === page.effectiveDisputeId}
      onSelect={() => page.selectDispute(d.id)}
    />
  ));
}

/** The scope switch and status filter above the case list. */
export function CaseQueueHeader({ page }: PageProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <CaseScope page={page} />
      <StatusFilter page={page} />
    </div>
  );
}

/** The list of cases; selecting one opens it in the detail panel. */
export function DisputeCaseList({ page }: PageProps) {
  return (
    <div className="space-y-2.5 lg:col-span-5">
      <CaseList page={page} />
    </div>
  );
}
