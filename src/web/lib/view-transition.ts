import { flushSync } from 'react-dom';

let running = false;
const FALLBACK_MS = 120;

/** Safari and every iPhone browser. Chrome's name also contains "AppleWebKit", but always as version 537.36. */
const isWebKit = () => /AppleWebKit\/(?!537\.36)/.test(navigator.userAgent);

/**
 * Runs a page change inside the browser's View Transitions API, so elements that
 * share a `view-transition-name` (such as a listing photo) glide to their new place.
 * `shared` gets that name only while the animation runs: two elements with one name
 * on the same page would make the browser cancel the animation.
 * Includes a 120ms safety fallback so a stalled headless compositor never swallows navigation.
 */
export function runViewTransition(update: () => void, shared?: { element: HTMLElement | null; name: string }): boolean {
  if (typeof document.startViewTransition !== 'function' || running) return false;
  // The animation crashes the page in WebKit after the filter panel or the search was used.
  if (isWebKit()) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  running = true;
  if (shared?.element) shared.element.style.viewTransitionName = shared.name;
  let didUpdate = false;
  let fallbackTimer = 0;
  const applyUpdate = () => {
    if (didUpdate) return;
    didUpdate = true;
    update();
  };
  const cleanUp = () => {
    window.clearTimeout(fallbackTimer);
    running = false;
    if (shared?.element) shared.element.style.viewTransitionName = '';
  };
  try {
    const transition = document.startViewTransition(() => {
      window.clearTimeout(fallbackTimer);
      flushSync(applyUpdate);
    });
    fallbackTimer = window.setTimeout(() => {
      if (!didUpdate) {
        transition.skipTransition?.();
        applyUpdate();
        cleanUp();
      }
    }, FALLBACK_MS);
    transition.finished.then(cleanUp, cleanUp);
    return true;
  } catch {
    cleanUp();
    applyUpdate();
    return true;
  }
}

/** The shared name that links a card photo to the photo on its product page. */
export const LISTING_PHOTO_TRANSITION = 'listing-photo';
