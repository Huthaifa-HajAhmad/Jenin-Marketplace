import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A heading that opens the content under it. The arrow turns when it is open. */
export function Disclosure({ label, defaultOpen = false, children }: { label: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="border-t border-line pt-tight">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-related text-subhead font-semibold text-ink">
        <span>{label}</span>
        <ChevronDown className="size-5 shrink-0 text-ink-muted transition-transform duration-200 in-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="pt-related">{children}</div>
    </details>
  );
}
