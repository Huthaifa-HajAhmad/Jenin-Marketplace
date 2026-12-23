import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

/** A visible error line. Screen readers announce it as soon as it appears. */
export function ErrorBanner({ message, className = '' }: { message: string | null | undefined; className?: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`flex animate-reveal items-start gap-2 rounded-control bg-danger-soft px-3 py-2.5 text-caption font-medium text-danger ${className}`.trim()}
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
    </div>
  );
}

/** A calm confirmation line, announced politely. */
export function NoticeBanner({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      role="status"
      className={`flex animate-reveal items-start gap-2 rounded-control bg-brand-soft px-3 py-2.5 text-caption font-medium text-brand ${className}`.trim()}
    >
      <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </div>
  );
}
