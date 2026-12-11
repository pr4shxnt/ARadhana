import { defineConfig } from 'vitest/config';
export default defineConfig({ test: {
  include: ['tests/pg-*.test.ts'], pool: 'forks', isolate: true,
  fileParallelism: false, maxWorkers: 1, testTimeout: 20_000, hookTimeout: 40_000,
  env: { NODE_ENV: 'test', CROSS_SITE_COOKIES: 'false' },
} });
