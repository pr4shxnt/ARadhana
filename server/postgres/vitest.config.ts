import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Select only the requested suite family; name filtering still checks each case.
const patternIndex = process.argv.indexOf('--testNamePattern');
const pattern = patternIndex < 0 ? '' : process.argv[patternIndex + 1] ?? '';
const families = ['tracer', 'integrity', 'ledger'].filter(name => pattern.includes(name));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: families.length ? families.map(name => `tests/${name}.test.ts`) : ['tests/**/*.test.ts'], pool: 'forks', isolate: true,
    fileParallelism: false, maxWorkers: 1, sequence: { concurrent: false },
    testTimeout: 30_000, hookTimeout: 15_000,
  },
});
