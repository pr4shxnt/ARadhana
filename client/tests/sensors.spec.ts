import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import navigation from './fixtures/traces/navigation.json' with { type: 'json' };
import { installSensors, progress, validateTrace } from './helpers/sensors';
import type { TraceStep } from './helpers/sensors';

const trace = navigation as TraceStep[];
const start = async (page: Page) => {
  await page.goto('/explore');
  await page.waitForLoadState('networkidle');
  await page.clock.runFor(100);
  await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot().watches)).toBe(1);
};

test('sensor tracer repeats timestamped GPS and heading observations in fresh contexts', async ({ browser }) => {
  validateTrace(trace);
  const runs: unknown[][] = [];
  for (let run = 0; run < 2; run++) {
    const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4179', serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      const api = await installSensors(page, { vendorFailure: true });
      await start(page);
      await expect(page.getByText('AR camera overlay failed to load — HUD compass still active.')).toBeVisible();
      const observations: unknown[] = [];
      let time = 0;
      for (const step of trace) {
        await page.clock.runFor(step.input.atMs - time);
        time = step.input.atMs;
        api.send(progress(step.distance, step.distance === 5));
        await expect(page.getByText('Synthetic Courtyard', { exact: true })).toHaveCount(1);
        await page.evaluate((input) => window.sensorProbe.input(input), step.input);
        await expect(page.getByText(step.heading!, { exact: true })).toBeVisible();
        await expect(page.getByText(/figure-8/)).toHaveCount(step.calibrating ? 1 : 0);
        const expectedFrames = trace.filter((s) => s.input.ordinal <= step.input.ordinal && s.input.kind === 'gps').map((s) => {
          const input = s.input;
          if (input.kind !== 'gps') throw new Error('Expected GPS');
          return { type: 'location', lat: input.lat, long: input.long, accuracy: input.accuracy };
        });
        await expect.poll(() => api.frames).toEqual(expectedFrames);
        const arrival = step.distance === 5;
        await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toHaveCount(arrival ? 1 : 0);
        observations.push({ atMs: time, heading: await page.getByText(step.heading!, { exact: true }).textContent(), calibration: step.calibrating, arrival, frames: [...api.frames] });
      }
      runs.push(observations);
      await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
      expect(api.unexpected).toEqual([]);
    } finally { await context.close(); }
  }
  expect(runs[1]).toEqual(runs[0]);
});

test('sensor tracer controlled scene executes real video follow RAF', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);
  api.send(progress(5, true, true));
  await expect(page.locator('a-video')).toHaveCount(1);
  const before = await page.evaluate(() => window.sensorProbe.followCalls);
  await page.clock.runFor(64);
  expect(await page.evaluate(() => window.sensorProbe.followCalls)).toBeGreaterThan(before);
  expect(await page.evaluate(() => window.sensorProbe.snapshot().frames)).toBe(1);
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect(page.locator('a-scene,a-video')).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});

test('sensor trace rejects malformed replay schedules without sorting sample timestamps', () => {
  expect(() => validateTrace(trace)).not.toThrow();
  expect(() => validateTrace([trace[1], trace[0]])).toThrow('Invalid trace');
  expect(() => validateTrace([{ ...trace[0], input: { ...trace[0].input, atMs: -1 } }])).toThrow('Invalid trace');
});
