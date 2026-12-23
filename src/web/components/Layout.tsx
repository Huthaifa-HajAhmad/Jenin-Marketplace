import { Suspense } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Outlet, useLocation } from 'react-router-dom';
import { AccountRail } from '@web/components/ui/shell/AccountRail';
import { AppHeader } from '@web/components/ui/shell/AppHeader';
import { BottomDock } from '@web/components/ui/shell/BottomDock';
import { isRetryableError } from '@web/lib/http';
import { isAccountRoute, navCount } from '@web/lib/navigation';
import { useAppBadge, useRouteTitleAndFocus, useShellAccount } from '@web/lib/use-shell';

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

export function Layout() {
  const { pathname } = useLocation();
  const { me, user, isLoadingAuth, isUnavailable, isStaff, counts } = useShellAccount();
  const unreadTotal = navCount('account', counts, isStaff);
  const showAccountNav = Boolean(user) && isAccountRoute(pathname);

  useAppBadge(unreadTotal);
  useRouteTitleAndFocus(unreadTotal);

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
      {isUnavailable && <ServerStatusStrip error={me.error} />}

      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pt-6 lg:pt-8 lg:pb-16">
        <div className={showAccountNav ? 'lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-8' : ''}>
          {showAccountNav && <AccountRail counts={counts} isStaff={isStaff} />}
          <div id="page-content" tabIndex={-1} className="min-w-0 scroll-mt-[calc(5rem+env(safe-area-inset-top))]">
            <Suspense fallback={<p role="status">جارٍ التحميل…</p>}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </main>

      <BottomDock counts={counts} isStaff={isStaff} />
    </div>
  );
}
