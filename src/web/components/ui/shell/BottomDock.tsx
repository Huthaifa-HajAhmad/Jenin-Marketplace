import { useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import { DOCK_NAV, isNavItemActive, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

function DockLink({ item, active, count }: { item: NavItem; active: boolean; count: number }) {
  const descriptionId = useId();
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      aria-describedby={count > 0 ? descriptionId : undefined}
      className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[18px] pt-1.5 pb-1 text-micro no-underline transition-colors duration-150 ${
        active ? 'font-semibold text-ink' : 'font-medium text-ink-muted hover:text-ink'
      }`}
    >
      <span
        className={`relative flex h-8 w-14 max-w-full items-center justify-center rounded-full transition-[background-color] duration-160 ease-out-strong ${
          active ? 'bg-sunken' : ''
        }`}
      >
        <Icon className="size-5" strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
        <CountBadge count={count} descriptionId={descriptionId} className="absolute -top-1 end-1.5" />
      </span>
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
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-stretch gap-0.5 bg-surface/90 px-1 pt-1 pb-[max(env(safe-area-inset-bottom),0.25rem)] shadow-dock backdrop-blur md:inset-x-auto md:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-1/2 md:w-[min(32rem,calc(100%-2rem))] md:-translate-x-1/2 md:rounded-[22px] md:pb-1 md:shadow-raised lg:hidden"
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
