import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default defineConfig({
  testDir: './tests',
  testMatch: 'integrated-tour.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  forbidOnly: true,
  reporter: 'list',
  outputDir: join(tmpdir(), 'aradhana-integrated-e2e'),
  use: {
    baseURL: 'http://127.0.0.1:4181',
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4181 --strictPort',
    url: 'http://127.0.0.1:4181',
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      VITE_API_URL: process.env.VITE_API_URL ?? 'http://127.0.0.1:3000/v1/api',
      VITE_WS_URL: process.env.VITE_WS_URL ?? 'ws://127.0.0.1:3000',
    },
  },
});
