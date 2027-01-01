import { useId } from 'react';
import { Bell, CircleHelp, Heart, LoaderCircle, ShoppingBag, Timer } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { BrandMark } from '@web/components/ui/BrandMark';
import { AccountMenu, AvatarInitial } from '@web/components/ui/shell/AccountMenu';
import { CountBadge } from '@web/components/ui/shell/CountBadge';
import type { AuthUser } from '@web/lib/api';
import { cn } from '@web/lib/cn';
import { formatDeadlineCountdown } from '@web/lib/formatters';
import { APP_SHORT_NAME_AR, HEADER_NAV, isNavItemActive, navCount, type NavItem } from '@web/lib/navigation';
import type { NavCountsDto } from '@web/lib/pilot-ops-api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useCheckoutHold } from '@web/lib/use-shell';

const PILL_CLASS =
  'h-11 items-center gap-2 rounded-full ps-1.5 pe-3 text-subhead font-medium text-canvas no-underline transition-[background-color] duration-150 hover:bg-white/10';
const ICON_BTN_CLASS =
  'relative flex size-11 max-sm:size-[44px] shrink-0 items-center justify-center rounded-full text-canvas transition-[background-color] duration-150 hover:bg-white/10 aria-[current=page]:bg-white/15';

function HeaderIconLink({ to, label, count, active, className = '', icon: Icon }: {
  to: string;
  label: string;
  count: number;
  active: boolean;
  className?: string;
  icon: typeof ShoppingBag;
}) {
  const descriptionId = useId();
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      aria-describedby={count > 0 ? descriptionId : undefined}
      className={cn(ICON_BTN_CLASS, className)}
    >
      <span className="sr-only">{label}</span>
      <Icon className="size-5" aria-hidden="true" />
      <CountBadge count={count} descriptionId={descriptionId} className="absolute -top-0.5 -end-0.5 ring-1 ring-canvas" />
    </Link>
  );
}

function HeaderLink({ item, active, count }: { item: NavItem; active: boolean; count: number }) {
  const descriptionId = useId();
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      aria-describedby={count > 0 ? descriptionId : undefined}
      className={`relative inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-subhead whitespace-nowrap no-underline xl:px-3.5 transition-colors duration-150 ${
        active ? 'bg-canvas font-semibold text-brand' : 'font-medium text-canvas hover:bg-white/10'
      } ${item.to === '/sell' && !active ? 'ring-1 ring-inset ring-canvas/60' : ''}`}
    >
      <span>{item.label}</span>
      <CountBadge count={count} descriptionId={descriptionId} />
    </Link>
  );
}

/** Countdown to the end of the cart reservation, visible on every page while it runs. */
function CheckoutHoldPill() {
  const { hold, nowMs } = useCheckoutHold();
  if (!hold) return null;
  const query = new URLSearchParams({ session: hold.checkoutSessionId, expiresAt: hold.expiresAt });
  return (
    <Link
      to={`/cart?${query.toString()}`}
      data-slot="checkout-hold"
      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-caption font-semibold text-accent no-underline"
    >
      <Timer className="size-4" aria-hidden="true" />
      <span className="sr-only">حجز السلة</span>
      <bdi dir="ltr" className="tabular-nums">{formatDeadlineCountdown(hold.expiresAt, nowMs)}</bdi>
    </Link>
  );
}

/**
 * What the account corner shows: a spinner while the server answers, sign-in for guests, the alias
 * otherwise. Phones leave the alias out, because "حسابي" is always in the bottom dock there.
 */
function AccountCorner({ user, isLoadingAuth, isUnavailable, counts, isStaff, pathname }: {
  pathname: string;
  user: AuthUser | null;
  isLoadingAuth: boolean;
  isUnavailable: boolean;
  counts: NavCountsDto | undefined;
  isStaff: boolean;
}) {
  if (isUnavailable || isLoadingAuth) {
    return (
      <span className="inline-flex h-11 items-center gap-2 px-2 text-caption text-canvas">
        <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        <span className="max-sm:sr-only">{isUnavailable ? 'جارٍ الاتصال…' : 'جارٍ التحقق…'}</span>
      </span>
    );
  }
  if (!user) {
    // The sign-in page is the destination of this button, so it hides there.
    if (pathname === '/auth') return null;
    return (
      <Link to={pathname === '/' ? '/auth' : SIGN_IN_AND_RETURN} className="inline-flex h-11 shrink-0 items-center rounded-full bg-canvas px-4 sm:px-5 text-subhead font-semibold text-brand no-underline transition-[background-color] duration-150 hover:bg-brand-soft">
        دخول
      </Link>
    );
  }
  const unread = navCount('account', counts, isStaff);
  return (
    <>
      <Link to="/auth" className={cn(PILL_CLASS, 'hidden max-w-[30vw] sm:inline-flex lg:hidden')}>
        <AvatarInitial name={user.aliasName} hasNews={unread > 0} />
        <span className="truncate">{user.aliasName}</span>
      </Link>
      <div className="hidden lg:block">
        <AccountMenu user={user} counts={counts} isStaff={isStaff} />
      </div>
    </>
  );
}

export function AppHeader({ user, isLoadingAuth = false, isUnavailable, counts, isStaff }: {
  user: AuthUser | null;
  isLoadingAuth?: boolean;
  /** True while the account request is failing, so the visitor is neither "signed in" nor "guest". */
  isUnavailable: boolean;
  counts: NavCountsDto | undefined;
  isStaff: boolean;
}) {
  const { pathname } = useLocation();
  const visibleNav = HEADER_NAV.filter((item) => isStaff || !item.staffOnly);
  return (
    <header data-on-brand className="sticky top-0 z-30 bg-brand pt-[env(safe-area-inset-top)] text-canvas">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-related px-shell sm:gap-cluster sm:px-cluster">
        <Link to="/" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-canvas no-underline lg:flex-none">
          <BrandMark className="size-9 max-sm:size-8 shrink-0" />
          <span className="truncate text-title font-bold max-[350px]:text-subhead lg:max-xl:text-heading">{APP_SHORT_NAME_AR}</span>
        </Link>

        <nav aria-label="التنقل الرئيسي" className="hidden items-center gap-1 lg:flex">
          {visibleNav.map((item) => (
            <HeaderLink key={item.to} item={item} active={isNavItemActive(item, pathname)} count={navCount(item.count, counts, isStaff)} />
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <CheckoutHoldPill />
          {!user && !isLoadingAuth && !isUnavailable && (
            <HeaderIconLink to="/help" label="المساعدة" count={0} active={pathname === '/help'} icon={CircleHelp} />
          )}
          {user && (
            <>
              <HeaderIconLink to="/cart" label="السلة" count={navCount('cart', counts, isStaff)} active={pathname === '/cart'} icon={ShoppingBag} />
              <HeaderIconLink
                to="/notifications"
                label="الإشعارات"
                count={navCount('notifications', counts, isStaff)}
                active={pathname === '/notifications'}
                icon={Bell}
                className="max-sm:[[data-slot=checkout-hold]~&]:hidden"
              />
              <HeaderIconLink
                to="/favorites"
                label="المفضلة"
                count={0}
                active={pathname === '/favorites'}
                icon={Heart}
              />
            </>
          )}
          <AccountCorner pathname={pathname} user={user} isLoadingAuth={isLoadingAuth} isUnavailable={isUnavailable} counts={counts} isStaff={isStaff} />
        </div>
      </div>
    </header>
  );
}
