import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { CONTROL_CLASS } from '@web/components/ui/Field';
import { cn } from '@web/lib/cn';

/**
 * A native select with the browser arrow replaced by a chevron at the inline end
 * (the left side in Arabic), with room so long labels never run under it.
 */
export function Select({
  className = '',
  wrapperClassName = '',
  children,
  ...props
}: ComponentProps<'select'> & { wrapperClassName?: string }) {
  return (
    <div className={cn('relative', wrapperClassName)}>
      <select className={cn('h-11 appearance-none pe-10', CONTROL_CLASS, className)} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
}
