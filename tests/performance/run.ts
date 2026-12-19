import { benchmark } from './marketplace';

console.table(await benchmark(1000, 30));
