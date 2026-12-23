import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@domain': path.resolve(rootDir, 'src/domain'),
      '@shared': path.resolve(rootDir, 'src/shared'),
      '@server': path.resolve(rootDir, 'src/server'),
      '@web': path.resolve(rootDir, 'src/web'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
