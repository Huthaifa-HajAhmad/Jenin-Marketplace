import { useEffect, useId, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import { ACCOUNT_NAV, isNavItemActive, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';

function RailLink({ item, index, active, count }: { item: NavItem; index: number; active: boolean; count: number }) {
  const descriptionId = useId();
  const ref = useRef<HTMLAnchorElement>(null);
  const Icon = item.icon;

  // Keep the first items pinned at the start (so "كشف الحساب" stays visible at 320px),
  // and center deeper active items so they never clip at the edge on phones.
  useEffect(() => {
    if (!active) return;
    if (index <= 1) {
      ref.current?.parentElement?.scrollTo?.({ left: 0 });
    } else {
      ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    }
  }, [active, index]);

  return (
    <Link
      ref={ref}
      to={item.to}
      aria-current={active ? 'page' : undefined}
      aria-describedby={count > 0 ? descriptionId : undefined}
      className={`inline-flex h-11 shrink-0 snap-start items-center gap-2 rounded-control px-3.5 text-subhead whitespace-nowrap no-underline transition-colors duration-150 lg:w-full ${
        active ? 'bg-brand font-semibold text-canvas' : 'font-medium text-ink-muted hover:bg-sunken hover:text-ink'
      }`}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className="lg:flex-1">{item.label}</span>
      <CountBadge count={count} descriptionId={descriptionId} />
    </Link>
  );
}

/**
 * Account services sidebar shown on desktop (1024px+). On mobile, subpages show a
 * compact back link to /auth instead of duplicating a horizontal pill rail.
 */
export function AccountRail({
  counts,
  isStaff,
}: {
  counts: NavCountsDto | undefined;
  isStaff: boolean;
}) {
  const { pathname } = useLocation();
  const items = ACCOUNT_NAV.filter((item) => isStaff || !item.staffOnly);
  return (
    <nav
      aria-label="خدمات الحساب"
      className="hidden lg:sticky lg:top-[calc(5rem+env(safe-area-inset-top))] lg:flex lg:flex-col lg:gap-1"
    >
      {items.map((item, index) => (
        <RailLink
          key={item.to}
          item={item}
          index={index}
          active={isNavItemActive(item, pathname)}
          count={navCount(item.count, counts, isStaff)}
        />
      ))}
    </nav>
  );
}
