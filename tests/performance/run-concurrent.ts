import { concurrentBenchmark } from './concurrent';

console.table([await concurrentBenchmark(1000, 30)]);
