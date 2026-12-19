import { expect, it } from 'vitest';
import { concurrentBenchmark } from '../performance/concurrent';

it('keeps one reservation per last unit with simultaneous buyers, seller and search traffic', async () => {
  const result = await concurrentBenchmark(100, 3);
  expect(result).toMatchObject({ rounds: 3, reservations: 3, conflicts: 3, searches: 3, sellerReads: 3 });
  expect(result.p95Ms).toBeGreaterThanOrEqual(result.medianMs);
}, 60000);
