import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type BadgeTone = 'brand' | 'accent' | 'info' | 'donation' | 'neutral' | 'danger';

const TONES: Record<BadgeTone, string> = {
  brand: 'bg-brand-soft text-brand ring-brand/20',
  accent: 'bg-accent-soft text-accent ring-accent/20',
  info: 'bg-info-soft text-info ring-info/20',
  donation: 'bg-donation-soft text-donation ring-donation/20',
  neutral: 'bg-sunken text-ink-muted ring-line-strong',
  danger: 'bg-danger-soft text-danger ring-danger/20',
};

/** A small pill label. Meaning comes from the tone and the words, never colour alone. */
export function Badge({
  tone = 'neutral',
  icon: Icon,
  className = '',
  children,
}: {
  tone?: BadgeTone;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex transition-colors duration-180 min-h-6 max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-start text-micro font-medium leading-snug ring-1 ring-inset ${TONES[tone]} ${className}`.trim()}
    >
      {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}
