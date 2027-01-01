import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** The page's main heading, with the same icon the navigation uses for that page. */
export function PageTitle({ icon: Icon, id, children }: { icon: LucideIcon; id?: string; children: ReactNode }) {
  return (
    <h1 id={id} className="flex items-center gap-related text-title font-bold text-brand">
      <Icon className="size-9 shrink-0 rounded-full bg-brand-soft p-2" aria-hidden="true" />
      {children}
    </h1>
  );
}
