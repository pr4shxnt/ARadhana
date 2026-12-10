import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: ['tests/**/*.test.ts'], pool: 'forks', isolate: true,
    fileParallelism: false, maxWorkers: 1, sequence: { concurrent: false },
    testTimeout: 30_000, hookTimeout: 15_000,
  },
});
