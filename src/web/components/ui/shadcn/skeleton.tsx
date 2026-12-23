import type { ComponentProps } from 'react';
import { cn } from '@web/lib/cn';

/** A grey placeholder block shown where content is still loading (from the shadcn/ui registry). */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn('animate-pulse rounded-tile bg-sunken', className)} {...props} />;
}
