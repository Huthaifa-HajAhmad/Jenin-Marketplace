import { lazy, type ComponentType } from 'react';

const RELOAD_KEY_PREFIX = 'jenin:chunk-reload:';

function readReloadFlag(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Returns false when the browser blocks storage. */
function writeReloadFlag(key: string, value: boolean): boolean {
  try {
    if (value) window.sessionStorage.setItem(key, '1');
    else window.sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads a lazy route module. If the chunk fails (for example after a new deployment
 * replaces old hashed files), reloads the page once and never loops on a second failure.
 */
export async function loadWithChunkRetry<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const storageKey = RELOAD_KEY_PREFIX + key;
  try {
    const mod = await loader();
    writeReloadFlag(storageKey, false);
    return mod;
  } catch (error) {
    if (typeof window !== 'undefined' && !readReloadFlag(storageKey) && writeReloadFlag(storageKey, true)) {
      window.location.reload();
    }
    throw error;
  }
}

export function lazyRoute<T extends ComponentType>(
  key: string,
  loader: () => Promise<{ default: T }>,
) {
  return lazy(() => loadWithChunkRetry(key, loader));
}
