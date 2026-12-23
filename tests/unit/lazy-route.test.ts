import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
const mockSessionStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
};

describe('loadWithChunkRetry', () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      sessionStorage: mockSessionStorage,
      location: { reload: vi.fn() },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reloads once when a lazy route chunk fails to load', async () => {
    const { loadWithChunkRetry } = await import('../../src/web/lib/lazy-route');
    const error = new TypeError('Failed to fetch dynamically imported module');

    await expect(
      loadWithChunkRetry('test-route', () => Promise.reject(error)),
    ).rejects.toBe(error);

    expect(window.location.reload).toHaveBeenCalledTimes(1);
    expect(storage.get('jenin:chunk-reload:test-route')).toBe('1');
  });

  it('does not reload again on a second failure for the same route', async () => {
    const { loadWithChunkRetry } = await import('../../src/web/lib/lazy-route');
    const error = new TypeError('ChunkLoadError');
    storage.set('jenin:chunk-reload:test-route', '1');

    await expect(
      loadWithChunkRetry('test-route', () => Promise.reject(error)),
    ).rejects.toBe(error);

    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it('never reloads when the browser blocks storage, because the reload could not be counted', async () => {
    const { loadWithChunkRetry } = await import('../../src/web/lib/lazy-route');
    const blocked = () => { throw new Error('storage is blocked'); };
    vi.stubGlobal('window', { sessionStorage: { getItem: blocked, setItem: blocked, removeItem: blocked }, location: { reload: vi.fn() } });
    await expect(loadWithChunkRetry('test-route', () => Promise.reject(new Error('missing file')))).rejects.toThrow('missing file');
    expect(window.location.reload).not.toHaveBeenCalled();
  });

  it('clears the reload marker after a successful load', async () => {
    const { loadWithChunkRetry } = await import('../../src/web/lib/lazy-route');
    storage.set('jenin:chunk-reload:test-route', '1');

    const result = await loadWithChunkRetry('test-route', () => Promise.resolve({ default: 'ok' }));

    expect(result).toEqual({ default: 'ok' });
    expect(storage.has('jenin:chunk-reload:test-route')).toBe(false);
    expect(window.location.reload).not.toHaveBeenCalled();
  });
});
