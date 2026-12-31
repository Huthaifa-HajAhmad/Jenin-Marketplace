import type { ReactNode } from 'react';
import { cn } from '@web/lib/cn';

/**
 * Surface tiers from DESIGN.md. Depth comes from shadows, not borders:
 * - card: a section on the page
 * - raised: sticky summaries, the active detail pane, dialogs
 * - sunken: stat tiles and read-only key/value boxes
 * - inset: a framed group of controls (prefer a fieldset with dividers when possible)
 */
export type CardTier = 'card' | 'raised' | 'sunken' | 'inset';

const TIERS: Record<CardTier, string> = {
  card: 'bg-surface rounded-card shadow-card p-card-pad sm:p-section',
  raised: 'bg-surface rounded-card shadow-raised p-card-pad sm:p-section',
  sunken: 'bg-sunken rounded-tile p-tile-pad',
  inset: 'bg-sunken rounded-[18px] p-inset-pad',
};

export function cardClass(tier: CardTier = 'card', className = ''): string {
  return cn(TIERS[tier], className);
}

export function Card({
  tier = 'card',
  as: Element = 'section',
  className,
  children,
  ...aria
}: {
  tier?: CardTier;
  as?: 'section' | 'div' | 'article' | 'aside';
  className?: string;
  children: ReactNode;
  id?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
}) {
  return (
    <Element className={cardClass(tier, className)} {...aria}>
      {children}
    </Element>
  );
}
