import { useId } from 'react';
import { Plus } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import { DOCK_NAV, isNavItemActive, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

/** Selling is the main action, so it is a filled circle that rises slightly above the dock. */
function SellCircle() {
  return (
    <span className="relative h-8 w-14 max-w-full">
      <span
        data-slot="dock-action"
        className="absolute -bottom-0.5 left-1/2 flex size-12 -translate-x-1/2 items-center justify-center rounded-full bg-brand text-canvas ring-4 ring-surface transition-[background-color,scale] duration-150 ease-out-strong group-hover:bg-brand-hover motion-safe:group-active:scale-[0.96]"
      >
        <Plus className="size-6" aria-hidden="true" />
      </span>
    </span>
  );
}

function DockIcon({ item, active, count, descriptionId }: { item: NavItem; active: boolean; count: number; descriptionId: string }) {
  const Icon = item.icon;
  return (
    <span
      className={`relative isolate flex h-8 w-14 max-w-full items-center justify-center before:absolute before:inset-0 before:-z-10 before:rounded-full before:bg-brand-soft before:transition-[opacity,scale] before:duration-200 before:ease-out-strong ${
        active ? '' : 'before:scale-x-50 before:opacity-0'
      }`}
    >
      <Icon className="size-5" strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
      <CountBadge count={count} descriptionId={descriptionId} className="absolute -top-1.5 end-0" />
    </span>
  );
}

function DockLink({ item, active, count }: { item: NavItem; active: boolean; count: number }) {
  const descriptionId = useId();
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      aria-describedby={count > 0 ? descriptionId : undefined}
      className={`group flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[18px] pt-1.5 pb-1 text-micro no-underline transition-colors duration-150 ${
        active ? 'font-semibold text-brand' : 'font-medium text-ink-muted hover:text-brand'
      }`}
    >
      {item.to === '/sell' ? <SellCircle /> : <DockIcon item={item} active={active} count={count} descriptionId={descriptionId} />}
      <span className="max-w-full truncate">{item.label}</span>
    </Link>
  );
}

/**
 * Phone and tablet navigation (below 1024px). On phones it is a full-width bar
 * that respects the iPhone home indicator; from 768px it becomes a centred
 * floating pill. left-1/2 with -translate-x-1/2 centres it in both reading directions.
 */
export function BottomDock({ counts, isStaff }: { counts: NavCountsDto | undefined; isStaff: boolean }) {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-stretch gap-0.5 bg-surface px-1 pt-1 pb-[max(env(safe-area-inset-bottom),0.25rem)] shadow-dock md:inset-x-auto md:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-1/2 md:w-[min(32rem,calc(100%-2rem))] md:-translate-x-1/2 md:rounded-[22px] md:pb-1 md:shadow-raised lg:hidden"
    >
      {DOCK_NAV.map((item) => (
        <DockLink
          key={item.to}
          item={item}
          active={isNavItemActive(item, pathname)}
          count={navCount(item.count, counts, isStaff)}
        />
      ))}
    </nav>
  );
}
