import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

/** A one-line success message after an action. Screen readers read it politely (role="status"). */
export function InlineNotice({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-control bg-brand-soft p-3 text-caption font-medium text-brand"
    >
      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** A one-line error message. Screen readers announce it at once (role="alert"). */
export function InlineError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-center gap-2 rounded-control bg-danger-soft p-3 text-caption font-medium text-danger">
      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
