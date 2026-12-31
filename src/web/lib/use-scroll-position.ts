import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** How far each visited page was scrolled. It lives as long as the tab, like the browser's own memory. */
const positions = new Map<string, number>();
/** A page may still be loading its list when Back returns to it, so restoring keeps trying for this long. */
const RESTORE_LIMIT_MS = 1_500;
const DEEP_LINK_PARAMS = ['orderId', 'groupId', 'offerId', 'inspectionId', 'disputeId', 'applyMerchant', 'request', 'listingId'];
let activeStop: (() => void) | null = null;

/** Stops any running scroll restoration when a notification deep-link or target takes over. */
export function cancelScrollRestore(): void {
  activeStop?.();
  activeStop = null;
}

/** Cancels general scroll restoration and scrolls a deep-link element into view. */
export function scrollToDeepLink(el: HTMLElement | null): void {
  cancelScrollRestore();
  el?.scrollIntoView?.({ block: 'center' });
}

function hasDeepLinkTarget(search: string, hash: string): boolean {
  if (hash) return true;
  const params = new URLSearchParams(search);
  return DEEP_LINK_PARAMS.some((key) => params.has(key));
}

/** Scrolls to `top` now, and guards against post-commit layout shifts and CSS scroll anchoring. Returns a function that gives up. */
function restoreScroll(top: number): () => void {
  cancelScrollRestore();
  const page = document.documentElement;
  page.style.overflowAnchor = 'none';
  page.scrollTop = top;
  if (typeof ResizeObserver === 'undefined') {
    page.style.overflowAnchor = '';
    return () => undefined;
  }

  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    page.style.overflowAnchor = '';
    if (activeStop === stop) activeStop = null;
    // A visitor who starts scrolling has taken over, so the page must not jump under their finger.
    window.removeEventListener('wheel', stop);
    window.removeEventListener('touchstart', stop);
    window.removeEventListener('keydown', stop);
  };
  const observer = new ResizeObserver(() => {
    if (Math.abs(page.scrollTop - top) > 1) page.scrollTop = top;
  });
  const timer = window.setTimeout(stop, RESTORE_LIMIT_MS);
  activeStop = stop;
  window.addEventListener('wheel', stop, { passive: true });
  window.addEventListener('touchstart', stop, { passive: true });
  window.addEventListener('keydown', stop, { passive: true });
  observer.observe(document.body);
  return stop;
}

/**
 * A new page opens at its top, and Back returns to the same place in the previous page.
 * Going forward inside one page (filters, "#section" links) leaves the scroll position alone.
 */
export function useScrollPosition() {
  const { key, pathname, search, hash } = useLocation();
  const navigationType = useNavigationType();
  const visit = `${key} ${pathname}`;
  const previous = useRef({ visit, pathname });

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    // Hands a page reload back to the browser, because this memory is lost with the page.
    const letBrowserRestore = () => { window.history.scrollRestoration = 'auto'; };
    window.addEventListener('pagehide', letBrowserRestore);
    return () => window.removeEventListener('pagehide', letBrowserRestore);
  }, []);

  useLayoutEffect(() => {
    const remember = () => positions.set(visit, document.documentElement.scrollTop);
    // Writing a filter to the address gives the same page a new key, so its position moves along.
    if (previous.current.pathname === pathname && navigationType !== 'POP') remember();
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [visit, pathname, navigationType]);

  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = { visit, pathname };
    const isFirstPage = from.visit === visit;
    if (navigationType === 'POP') return isFirstPage ? undefined : restoreScroll(positions.get(visit) ?? 0);
    if (from.pathname === pathname) return undefined;
    if (hasDeepLinkTarget(search, hash)) {
      cancelScrollRestore();
      document.documentElement.scrollTop = 0;
      return undefined;
    }
    return restoreScroll(0);
  }, [visit, pathname, search, hash, navigationType]);
}
