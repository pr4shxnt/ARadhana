import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    pool: 'forks',
    isolate: true,
    fileParallelism: false,
    maxWorkers: 1,
    sequence: { concurrent: false },
    testTimeout: 10_000,
    hookTimeout: 15_000,
    env: { NODE_ENV: 'test', CROSS_SITE_COOKIES: 'false' },
  },
});
