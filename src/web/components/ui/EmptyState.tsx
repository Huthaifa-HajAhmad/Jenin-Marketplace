import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** A one-line empty state that points to the next step instead of a dead box. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  headingLevel = 2,
  className = '',
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  headingLevel?: 1 | 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 1 ? 'h1' : headingLevel === 2 ? 'h2' : 'h3';
  const headingClass = headingLevel === 1 ? 'text-title font-bold text-ink' : 'text-heading font-semibold text-ink';
  return (
    <div className={`flex flex-col items-center gap-related px-related py-cluster text-center ${className}`.trim()}>
      <span className="flex size-12 items-center justify-center rounded-full bg-sunken text-ink-muted">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <Heading className={headingClass}>{title}</Heading>
      {description && <p className="max-w-sm text-body text-ink-muted">{description}</p>}
      {(action || secondaryAction) && (
        <div className="flex w-full flex-col items-stretch justify-center gap-related pt-tight sm:w-auto sm:flex-row sm:items-center">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
