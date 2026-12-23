import { flushSync } from 'react-dom';

let running = false;

/**
 * Runs a page change inside the browser's View Transitions API, so elements that
 * share a `view-transition-name` (such as a listing photo) glide to their new place.
 * `shared` gets that name only while the animation runs: two elements with one name
 * on the same page would make the browser cancel the animation.
 * Returns false, doing nothing, when the browser lacks the API, the visitor asked for
 * reduced motion, or another transition is still running; the caller then navigates
 * the ordinary way.
 */
export function runViewTransition(update: () => void, shared?: { element: HTMLElement | null; name: string }): boolean {
  if (typeof document.startViewTransition !== 'function' || running) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  running = true;
  if (shared?.element) shared.element.style.viewTransitionName = shared.name;
  // flushSync renders the new page inside the callback, so the browser captures it.
  const transition = document.startViewTransition(() => flushSync(update));
  const cleanUp = () => {
    running = false;
    if (shared?.element) shared.element.style.viewTransitionName = '';
  };
  transition.finished.then(cleanUp, cleanUp);
  return true;
}

/** The shared name that links a card photo to the photo on its product page. */
export const LISTING_PHOTO_TRANSITION = 'listing-photo';
