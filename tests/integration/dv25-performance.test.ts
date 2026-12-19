import { expect, it } from 'vitest';
import { benchmark } from '../performance/marketplace';

it('measures successful browse, Arabic search and detail requests on isolated listings', async () => {
  const results = await benchmark(100, 3);
  expect(results.map(row => [row.scenario, row.matches])).toEqual([
    ['browse', 103], ['arabic-search', 50], ['detail', 1],
  ]);
  for (const row of results) {
    expect(row.samples).toBe(3);
    expect(row.medianMs).toBeGreaterThanOrEqual(0);
    expect(row.p95Ms).toBeGreaterThanOrEqual(row.medianMs);
  }
});
