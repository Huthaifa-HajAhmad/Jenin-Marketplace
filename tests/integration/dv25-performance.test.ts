import { expect, it, vi } from 'vitest';
import { benchmark, summarize } from '../performance/marketplace';

it('averages the two middle samples and uses the nearest rank for the 95th percentile', () => {
  expect(summarize([12, 1, 8, 4])).toEqual({ medianMs: 6, p95Ms: 12 });
  expect(summarize([3, 1, 2])).toEqual({ medianMs: 2, p95Ms: 3 });
});

it('measures and logs individual and mixed requests on isolated listings', async ({ onTestFinished }) => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  onTestFinished(() => { info.mockRestore(); });
  const results = await benchmark(100, 3);
  expect(results.map(row => [row.scenario, row.matches])).toEqual([
    ['browse', 103], ['arabic-search', 50], ['detail', 1], ['mixed-batch', null],
  ]);
  // Three individual requests and a batch of three, once to warm up and three times to measure.
  expect(info.mock.calls.filter(([line]) => JSON.parse(line).status === 200)).toHaveLength(24);
  for (const row of results) {
    expect(row.samples).toBe(3);
    expect(row.medianMs).toBeGreaterThanOrEqual(0);
    expect(row.p95Ms).toBeGreaterThanOrEqual(row.medianMs);
  }
});
