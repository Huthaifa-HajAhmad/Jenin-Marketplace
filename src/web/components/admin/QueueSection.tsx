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
    <Card id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 space-y-group">
      <div className="flex flex-wrap items-center justify-between gap-related">
        <h2 id={`${id}-title`} className="text-heading font-semibold text-ink">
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
  return <ul className="list-none divide-y divide-line p-0">{children}</ul>;
}

/** One row: details at the start, actions at the end, an optional error below. */
export function QueueRow({
  details,
  actions,
  footer,
  isLeaving = false,
}: {
  details: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Fades the row while its action runs, so staff see which one they answered. */
  isLeaving?: boolean;
}) {
  return (
    <li className={`flex flex-col gap-group py-group transition-opacity duration-200 first:pt-0 last:pb-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${isLeaving ? 'opacity-50' : ''}`}>
      <div className="min-w-0 max-w-full space-y-related text-caption text-ink-muted [overflow-wrap:anywhere]">{details}</div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-related">{actions}</div>}
      {footer && <div className="w-full space-y-related">{footer}</div>}
    </li>
  );
}
