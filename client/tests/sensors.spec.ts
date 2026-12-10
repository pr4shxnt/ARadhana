import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import navigation from './fixtures/traces/navigation.json' with { type: 'json' };
import { installSensors, progress, validateTrace } from './helpers/sensors';
import type { TraceStep } from './helpers/sensors';
import errors from './fixtures/traces/errors.json' with { type: 'json' };
import { deferred } from './helpers/api';

const emptyResources = { watches: 0, listeners: 0, frames: 0, timers: 0, intervals: 0, tracks: 0, sockets: 0 };

const trace = navigation as TraceStep[];
const start = async (page: Page) => {
  await page.goto('/explore');
  await page.waitForLoadState('networkidle');
  await page.clock.runFor(100);
  await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot().watches)).toBe(1);
  expect(await page.evaluate(() => window.sensorProbe.snapshot().sockets)).toBe(1);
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

test('sensor lifecycle retired callbacks cannot resurrect a stopped session', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect(page.getByRole('heading', { name: 'Explore', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  await page.evaluate(() => window.sensorProbe.late());
  await page.clock.runFor(4000);
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  await expect(page).toHaveURL('/explore');
  expect(api.frames).toEqual([]);
  expect(api.unexpected).toEqual([]);
});

test('sensor lifecycle three video sessions release handles and media tracks', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);
  for (let cycle = 0; cycle < 3; cycle++) {
    if (cycle > 0) {
      await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
      await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
    }
    api.send(progress(5, true, true));
    await expect(page.locator('a-video')).toHaveCount(1);
    await page.clock.runFor(64);
    expect(await page.evaluate(() => window.sensorProbe.snapshot().frames)).toBe(1);
    await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
    await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
    await page.evaluate(() => { window.sensorProbe.late(); window.sensorProbe.loadScenes(); });
    await page.clock.runFor(64);
    await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
    await expect(page.locator('a-video,a-scene')).toHaveCount(0);
  }
  expect(api.unexpected).toEqual([]);
});

for (const stage of ['start', 'ticket'] as const) {
  test(`sensor lifecycle unmount while ${stage} pending cannot allocate a retired socket`, async ({ page }) => {
    const api = await installSensors(page);
    const gate = deferred();
    if (stage === 'start') api.holdStart(gate.promise); else api.holdTicket(gate.promise);
    try {
      await page.goto('/explore');
      await page.waitForLoadState('networkidle');
      await page.clock.runFor(100);
      await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
      await (stage === 'start' ? api.startRequested.promise : api.ticketRequested.promise);
      await page.getByRole('button', { name: 'Home', exact: true }).click({ force: true });
      await expect(page).toHaveURL('/dashboard');
      gate.release();
      await page.waitForLoadState('networkidle');
      await page.clock.runFor(100);
      await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
      expect(api.sockets).toHaveLength(0);
      expect(api.unexpected).toEqual([]);
    } finally { gate.release(); }
  });
}

test('sensor lifecycle delayed scene loaded and socket open after route unmount are inert', async ({ page }) => {
  const api = await installSensors(page, { sceneLoaded: false });
  await start(page);
  api.send(progress(5, true, true));
  await expect(page.locator('video[id^="ar-video-src"]')).toHaveCount(1);
  await expect(page.locator('a-video')).toHaveCount(0);
  // Browser history navigation is a real route unmount, not a replacement UI.
  await page.evaluate(() => { history.pushState(null, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.evaluate(() => { window.sensorProbe.loadScenes(); window.sensorProbe.late(); });
  await page.clock.runFor(100);
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  expect(await page.evaluate(() => window.sensorProbe.liveEntities())).toBe(0);
  expect(api.frames).toEqual([]);
});

for (const options of [{ permission: 'denied' }, { permission: 'reject' }, { missingGPS: true }] as const) {
  test(`sensor permission gate ${JSON.stringify(options)}`, async ({ page }) => {
    const api = await installSensors(page, options);
    await page.goto('/explore');
    await page.waitForLoadState('networkidle');
    await page.clock.runFor(100);
    await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
    await expect(page.getByText('permission' in options ? /Compass permission was denied|Could not request compass permission/ : /does not support geolocation/)).toBeVisible();
    expect(api.calls.some((call) => call.path === '/user-progress' && call.method === 'POST')).toBe(false);
    expect(await page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  });
}

test('sensor GPS denied unavailable timeout inject and recover without invented feedback', async ({ page }) => {
  const api = await installSensors(page, { vendorFailure: true });
  await start(page);
  for (const error of errors) await page.evaluate((code) => window.sensorProbe.error(code), error.code);
  expect(await page.evaluate(() => window.sensorProbe.gpsErrors)).toEqual([1, 2, 3]);
  await page.evaluate(() => window.sensorProbe.input({ kind: 'gps', lat: 27, long: 85, accuracy: 4, atMs: 0, sampleTimestamp: 0, ordinal: 0 }));
  await expect.poll(() => api.frames).toEqual([{ type: 'location', lat: 27, long: 85, accuracy: 4 }]);
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
});

test('sensor lifecycle delayed socket open while loading cannot revive an unmounted page', async ({ page }) => {
  const api = await installSensors(page, { delayOpen: true });
  await page.goto('/explore');
  await page.waitForLoadState('networkidle');
  await page.clock.runFor(100);
  await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
  await expect.poll(() => api.sockets.length).toBe(1);
  await expect(page.getByText('Getting your position...')).toBeVisible();
  expect(await page.evaluate(() => window.sensorProbe.snapshot().watches)).toBe(0);
  await page.getByRole('button', { name: 'Home', exact: true }).click({ force: true });
  await expect(page).toHaveURL('/dashboard');
  await page.evaluate(() => window.sensorProbe.open());
  await page.clock.runFor(100);
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  await expect(page).toHaveURL('/dashboard');
});

test('sensor lifecycle pending vendor completion cannot mount scene after unmount', async ({ page }) => {
  const api = await installSensors(page);
  const requested = deferred();
  const gate = deferred();
  await page.context().route('**/vendor/aframe.min.js', async (route) => {
    requested.release(); await gate.promise;
    await route.fulfill({ contentType: 'application/javascript', body: '/* delayed vendor boundary */' });
  });
  try {
    await page.goto('/explore');
    await page.waitForLoadState('networkidle');
    await page.clock.runFor(100);
    await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
    await requested.promise;
    await page.getByRole('button', { name: 'Home', exact: true }).click({ force: true });
    await expect(page).toHaveURL('/dashboard');
    gate.release();
    await page.waitForLoadState('networkidle');
    await page.clock.runFor(100);
    await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
    await expect(page.locator('a-scene')).toHaveCount(0);
    expect(api.sockets).toHaveLength(0);
  } finally { gate.release(); }
});

test('sensor lifecycle side quest interval and live toast timer are released on exit', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);
  const story = progress(5, true, true);
  story.nextWaypoint.type = 'side_quest';
  api.send(story);
  await expect(page.locator('a-video')).toHaveCount(1);
  await page.locator('video[id^="ar-video-src"]').dispatchEvent('ended');
  await page.getByRole('button', { name: 'Accept side quest', exact: true }).click({ force: true });
  await expect(page.getByText(/Side quest in progress/)).toBeVisible();
  api.send({ type: 'visit_result', confirmed: true });
  await expect(page.getByText('Checkpoint reached!', { exact: true })).toBeVisible();
  const live = await page.evaluate(() => window.sensorProbe.snapshot());
  expect(live.intervals).toBe(1);
  expect(live.timers).toBe(1);
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await page.clock.runFor(400_000);
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  expect(api.frames).toEqual([]);
});

test('sensor media rejection retains tap fallback and pending model load is disposed', async ({ page }) => {
  const api = await installSensors(page, { playReject: true, sceneLoaded: false });
  await start(page);
  api.send(progress(5, true, true));
  await expect(page.getByRole('button', { name: 'Play video', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play video', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  api.send(progress(5, true, false, true));
  await expect(page.locator('.touch-none')).toHaveCount(1);
  // Fullscreen model3d gesture layer sits at z-40 over the z-20 header; trigger route unmount directly.
  await page.evaluate(() => { history.pushState(null, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.evaluate(() => window.sensorProbe.loadScenes());
  await page.clock.runFor(100);
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  expect(await page.evaluate(() => window.sensorProbe.liveEntities())).toBe(0);
});
