import { Suspense, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { isAccountVerified } from '@web/lib/auth-api';
import { markNotificationReadApi } from '@web/lib/notification-api';
import { clearWelcomePending, isAccountUnfinished, isOnboardingView } from '@web/components/auth/onboarding/is-onboarding';
import { PageLoading } from '@web/components/ui/PageLoading';
import { AccountRail } from '@web/components/ui/shell/AccountRail';
import { AppHeader } from '@web/components/ui/shell/AppHeader';
import { BottomDock } from '@web/components/ui/shell/BottomDock';
import { isRetryableError } from '@web/lib/http';
import { PUBLIC_INFO_ROUTES, isAccountRoute, navCount } from '@web/lib/navigation';
import { rememberReturnPath } from '@web/lib/return-path';
import { useScrollPosition } from '@web/lib/use-scroll-position';
import { useAppBadge, useRouteTitleAndFocus, useShellAccount } from '@web/lib/use-shell';
import { PreviewBar, ThemeContext, useStorefrontTheme } from './StorefrontTheme';

/** Shown while the account request fails, instead of wrongly treating the visitor as signed out. */
function ServerStatusStrip({ error }: { error: unknown }) {
  const message = isRetryableError(error)
    ? 'الخادم يستيقظ الآن… نعيد المحاولة تلقائياً.'
    : 'تعذّر تحميل حسابك. نعيد المحاولة تلقائياً.';
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-info-soft px-4 py-2 text-caption font-medium text-info">
      <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

/** Onboarding gets the whole window on every screen size, without the app's header and dock. */
function OnboardingLayout({ statusError }: { statusError?: unknown }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      {statusError !== undefined && <ServerStatusStrip error={statusError} />}
      <main id="page-content" tabIndex={-1} className="flex w-full flex-1 flex-col outline-none">
        <Outlet />
      </main>
    </div>
  );
}

export function Layout() {
  const { pathname, search, state } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const handledNotifRead = useRef<string | null>(null);
  const { me, user, isLoadingAuth, isUnavailable, isStaff, counts } = useShellAccount();
  const theme = useStorefrontTheme(me.data?.theme, user?.role === 'admin' ? user.id : undefined);
  const unreadTotal = navCount('account', counts, isStaff);
  const showAccountNav = Boolean(user) && isAccountRoute(pathname);

  useAppBadge(unreadTotal);
  useRouteTitleAndFocus(unreadTotal);
  useScrollPosition();
  useEffect(() => rememberReturnPath(pathname + search), [pathname, search]);
  useEffect(() => {
    if (!user || pathname !== '/auth') clearWelcomePending();
  }, [user, pathname]);
  useEffect(() => {
    const notifId = searchParams.get('notifRead');
    if (!notifId || !notifId.startsWith('ntf_') || !isAccountVerified(user)) return;
    if (handledNotifRead.current === notifId) return;
    handledNotifRead.current = notifId;
    const next = new URLSearchParams(searchParams);
    next.delete('notifRead');
    setSearchParams(next, { replace: true });
    void markNotificationReadApi(notifId)
      .then(() => Promise.all([
        qc.invalidateQueries({ queryKey: ['notifications'] }),
        qc.invalidateQueries({ queryKey: ['nav-counts'] }),
      ]))
      .catch(() => undefined);
  }, [qc, searchParams, setSearchParams, user]);

  // A signed-in account that is not finished can't use the app yet, so it goes back to finish.
  const isUnfinished = user !== null && isAccountUnfinished(user);
  if (isUnfinished && pathname !== '/auth' && !PUBLIC_INFO_ROUTES.includes(pathname)) return <Navigate to="/auth" replace />;
  // While the account is still loading or the server is waking up, /auth already uses the
  // onboarding layout: switching later would rebuild the page and wipe a typed phone number.
  if (pathname === '/auth' && (isLoadingAuth || isUnavailable || isOnboardingView(user, state))) {
    return <OnboardingLayout statusError={isUnavailable ? me.error : undefined} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        tabIndex={0}
        href="#page-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-[calc(0.5rem+env(safe-area-inset-top))] focus:start-2 focus:z-50 focus:rounded-control focus:bg-surface focus:p-3 focus:shadow-raised"
      >
        انتقل إلى محتوى الصفحة
      </a>
      <AppHeader
        user={user}
        isLoadingAuth={isLoadingAuth}
        isUnavailable={isUnavailable}
        counts={counts}
        isStaff={isStaff}
      />
      <PreviewBar {...theme} />
      {isUnavailable && <ServerStatusStrip error={me.error} />}

      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-shell pt-cluster pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-cluster sm:pt-section lg:pt-section-lg lg:pb-16">
        <div className={showAccountNav ? 'lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-region' : ''}>
          {showAccountNav && <AccountRail counts={counts} isStaff={isStaff} />}
          <div className="min-w-0 space-y-related">
            {showAccountNav && pathname !== '/auth' && (
              <Link
                to="/auth"
                className="inline-flex min-h-11 items-center gap-tight rounded-control px-related text-subhead font-semibold text-brand no-underline transition-colors hover:bg-brand-soft active:bg-brand-soft lg:hidden"
              >
                <ArrowRight className="size-4" aria-hidden="true" />
                <span>حسابي</span>
              </Link>
            )}
            <div id="page-content" data-product-entry={state === 'product-entry' || undefined} tabIndex={-1} className="min-w-0 scroll-mt-[calc(5rem+env(safe-area-inset-top))]">
              <Suspense fallback={<PageLoading />}>
                <ThemeContext.Provider value={theme}><Outlet /></ThemeContext.Provider>
              </Suspense>
            </div>
          </div>
        </div>
      </main>

      <BottomDock counts={counts} isStaff={isStaff} />
    </div>
  );
}
