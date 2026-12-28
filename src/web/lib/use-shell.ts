import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { fetchMe, isAccountVerified } from '@web/lib/api';
import { readCheckoutHold, subscribeCheckoutHold, type CheckoutHold } from '@web/lib/checkout-hold';
import { APP_NAME_AR, routeTitle } from '@web/lib/navigation';
import { fetchNavCounts } from '@web/lib/pilot-ops-api';
import { queryKeys } from '@web/lib/query-keys';

/**
 * The signed-in account. While the request fails (for example the server is
 * still waking up) it keeps retrying every 5 seconds, so the shell can say
 * "waking up" instead of wrongly showing the visitor as signed out.
 */
export function useMe() {
  return useQuery({
    queryKey: queryKeys.me(),
    queryFn: fetchMe,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.status === 'error' ? 5_000 : false),
  });
}

/** Live counters for the navigation, refreshed every minute while the tab is visible. */
export function useNavCounts(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.navCounts(userId),
    queryFn: fetchNavCounts,
    enabled: Boolean(userId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

/**
 * The signed-in account as the app shell sees it. "Unavailable" means the account
 * request failed and nothing is cached, which is not the same as being signed out.
 */
export function useShellAccount() {
  const me = useMe();
  const user = me.data?.user ?? null;
  const isLoadingAuth = me.isPending && !me.data;
  const isUnavailable = me.isError && !me.data;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';
  const navUserId = isAccountVerified(user) && user?.isAdultConfirmed ? user.id : null;
  const { data: counts } = useNavCounts(navUserId);
  return { me, user, isLoadingAuth, isUnavailable, isStaff, counts };
}

/** Mirrors the unread total on the installed app icon, where the browser supports it. */
export function useAppBadge(total: number) {
  useEffect(() => {
    if (total > 0) void navigator.setAppBadge?.(total).catch(() => undefined);
    else void navigator.clearAppBadge?.().catch(() => undefined);
  }, [total]);
}

/**
 * Keeps the tab title in step with the page and, after each in-app navigation,
 * moves keyboard focus to the page content so screen readers start at the new page.
 */
export function useRouteTitleAndFocus(unreadTotal: number) {
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);

  useEffect(() => {
    const prefix = unreadTotal > 0 ? `(${unreadTotal}) ` : '';
    document.title = `${prefix}${routeTitle(pathname)} | ${APP_NAME_AR}`;
  }, [pathname, unreadTotal]);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    document.getElementById('page-content')?.focus({ preventScroll: true });
  }, [pathname]);
}

/** The running checkout hold and the current time, ticking once a second while a hold exists. */
export function useCheckoutHold(): { hold: CheckoutHold | null; nowMs: number } {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [hold, setHold] = useState<CheckoutHold | null>(() => readCheckoutHold());

  useEffect(() => subscribeCheckoutHold(() => setHold(readCheckoutHold())), []);

  useEffect(() => {
    if (!hold) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (Date.parse(hold.expiresAt) <= now) setHold(readCheckoutHold(now));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [hold]);

  return { hold, nowMs };
}
