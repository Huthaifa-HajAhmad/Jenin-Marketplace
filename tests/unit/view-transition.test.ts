// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runViewTransition } from '../../src/web/lib/view-transition';

function stubTransitions() {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const start = vi.fn((update: () => void) => {
    update();
    return { finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition: () => {} };
  });
  Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
  return { start, finish: async () => { finish(); await finished; await Promise.resolve(); } };
}

describe('runViewTransition', () => {
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, 'startViewTransition');
    vi.unstubAllGlobals();
  });

  it('does nothing when the browser has no View Transitions API', () => {
    const photo = document.createElement('div');
    expect(runViewTransition(() => {}, { element: photo, name: 'listing-photo' })).toBe(false);
    expect(photo.style.viewTransitionName).toBe('');
  });

  it('does nothing for visitors who asked for reduced motion', () => {
    const { start } = stubTransitions();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    expect(runViewTransition(() => {})).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it('names the shared element only while the transition runs, and ignores a second start meanwhile', async () => {
    const { start, finish } = stubTransitions();
    const first = document.createElement('div');
    const second = document.createElement('div');

    expect(runViewTransition(() => {}, { element: first, name: 'listing-photo' })).toBe(true);
    expect(first.style.viewTransitionName).toBe('listing-photo');
    // Two elements with one name would make the browser abort the animation.
    expect(runViewTransition(() => {}, { element: second, name: 'listing-photo' })).toBe(false);
    expect(second.style.viewTransitionName).toBe('');
    expect(start).toHaveBeenCalledTimes(1);

    await finish();
    expect(first.style.viewTransitionName).toBe('');
    expect(runViewTransition(() => {})).toBe(true);
  });

  it('runs the update via fallback timer and cleans up if startViewTransition stalls', () => {
    vi.useFakeTimers();
    const skipTransition = vi.fn();
    Object.defineProperty(document, 'startViewTransition', {
      value: vi.fn(() => ({
        finished: new Promise<void>(() => {}),
        ready: new Promise<void>(() => {}),
        updateCallbackDone: new Promise<void>(() => {}),
        skipTransition,
      })),
      configurable: true,
    });
    const photo = document.createElement('div');
    const update = vi.fn();

    expect(runViewTransition(update, { element: photo, name: 'listing-photo' })).toBe(true);
    expect(update).not.toHaveBeenCalled();

    vi.advanceTimersByTime(120);
    expect(skipTransition).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(photo.style.viewTransitionName).toBe('');
    expect(runViewTransition(() => {})).toBe(true);
  });
});
