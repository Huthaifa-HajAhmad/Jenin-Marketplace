import type { ReactNode } from 'react';
import { Card } from '@web/components/ui';

/** A titled queue card that the summary chips can jump to. */
export function QueueSection({
  id,
  title,
  count,
  action,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="m-0 text-heading font-semibold text-ink">
          {title}
          {count !== undefined && (
            <span className="ms-2 text-subhead font-medium text-ink-muted">
              (<bdi dir="ltr" className="tabular-nums">{count}</bdi>)
            </span>
          )}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** A list whose rows are separated by thin lines instead of boxes. */
export function QueueList({ children }: { children: ReactNode }) {
  return <ul className="m-0 list-none divide-y divide-line p-0">{children}</ul>;
}

/** One row: details at the start, actions at the end, an optional error below. */
export function QueueRow({
  details,
  actions,
  footer,
}: {
  details: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5 text-caption text-ink-muted">{details}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {footer && <div className="w-full space-y-2">{footer}</div>}
    </li>
  );
}
