import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

/**
 * A short result line after an action. Errors use role="alert" so screen
 * readers announce them at once; successes use role="status" (announced politely).
 */
export function Notice({ tone, children }: { tone: 'success' | 'error'; children: ReactNode }) {
  const isError = tone === 'error';
  const Icon = isError ? AlertCircle : CheckCircle2;
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-tile p-3 text-caption animate-reveal ${
        isError ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand'
      }`}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** The message of a failed request, or null while there is no error. */
export function errorText(error: unknown): string | null {
  return error instanceof Error ? error.message : null;
}
