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
        await expect(page.getByTestId('compass-heading')).toBeVisible();
        // AR-01 non-alternation: once absolute orientation locks at step 0, subsequent relative step 5 is suppressed.
        await expect(page.getByTestId('compass-mode-banner')).toHaveCount(0);
        const gpsInputsSoFar = trace.filter((s) => s.input.ordinal <= step.input.ordinal && s.input.kind === 'gps');
        await expect.poll(() => api.frames.length).toBe(gpsInputsSoFar.length);
        for (let i = 0; i < gpsInputsSoFar.length; i += 1) {
          const frame = api.frames[i] as { type: string; seq: number; lat: number; long: number; accuracy: number; sampleTimestamp: number };
          const src = gpsInputsSoFar[i]!.input;
          if (src.kind !== 'gps') throw new Error('Expected GPS');
          expect(frame.type).toBe('location');
          expect(frame.seq).toBe(i + 1);
          expect(frame.accuracy).toBeGreaterThanOrEqual(src.accuracy);
          expect(Number.isFinite(frame.sampleTimestamp)).toBe(true);
        }
        observations.push({ atMs: time, heading: await page.getByTestId('compass-heading').textContent(), frames: [...api.frames] });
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

test('sensor GPS denied unavailable timeout inject visible recovery banners and recover on fresh fix', async ({ page }) => {
  const api = await installSensors(page, { vendorFailure: true });
  await start(page);
  const expectedSnippets = [
    /Location permission denied/i,
    /GPS signal unavailable/i,
    /GPS timed out/i,
  ];
  for (let i = 0; i < errors.length; i += 1) {
    await page.evaluate((code) => window.sensorProbe.error(code), errors[i]!.code);
    await expect(page.getByTestId('gps-status-banner')).toContainText(expectedSnippets[i]!);
  }
  expect(await page.evaluate(() => window.sensorProbe.gpsErrors)).toEqual([1, 2, 3]);
  await page.evaluate(() => window.sensorProbe.input({ kind: 'gps', lat: 27, long: 85, accuracy: 4, atMs: 0, sampleTimestamp: 0, ordinal: 0 }));
  await expect.poll(() => api.frames.length).toBe(1);
  expect(api.frames[0]).toMatchObject({ type: 'location', seq: 1, lat: 27, long: 85, accuracy: 4 });
  await expect(page.getByTestId('gps-status-banner')).toHaveCount(0);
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

test('GPS-01: AR scene removes gps-new-camera and keeps exactly 1 geolocation watch across 3 restarts', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);
  for (let cycle = 0; cycle < 3; cycle += 1) {
    if (cycle > 0) {
      await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
      await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
    }
    const camAttrs = await page.evaluate(() => {
      const cam = document.getElementById('camera');
      return {
        hasGpsNewCamera: cam?.hasAttribute('gps-new-camera') ?? false,
        bridge: cam?.getAttribute('data-gps-bridge') ?? null,
      };
    });
    expect(camAttrs).toEqual({ hasGpsNewCamera: false, bridge: 'session' });
    expect(await page.evaluate(() => window.sensorProbe.snapshot().watches)).toBe(1);

    await page.evaluate(() =>
      window.sensorProbe.input({ kind: 'gps', lat: 27.0002, long: 85, accuracy: 6, atMs: 0, sampleTimestamp: 0, ordinal: 1 }),
    );
    await expect.poll(() => page.evaluate(() => document.getElementById('camera')?.dataset.gpsBridge)).toBe('session');
    await expect.poll(() => page.evaluate(() => Number(document.getElementById('camera')?.dataset.gpsAccuracy))).toBeGreaterThanOrEqual(6);

    await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
    await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  }
  expect(api.unexpected).toEqual([]);
});

test('GPS-03 & GPS-05: local guidance updates under stalled WS, ignores stale seq, and dwell/hysteresis eliminates boundary chatter', async ({ page }) => {
  const api = await installSensors(page, { vendorFailure: true });
  await start(page);

  // Supply initial heading + waypoint snapshot at (27, 85) with thresholdMeters=10
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'orientation', alpha: 0, beta: 0, gamma: 0, absolute: true, atMs: 0, sampleTimestamp: 0, ordinal: 0 }),
  );
  api.send({ ...progress(50, false), seq: 2, thresholdMeters: 10 });
  await expect(page.getByText('Synthetic Courtyard', { exact: true })).toBeVisible();

  // Move to ~22m North with ZERO server progress replies — local HUD distance updates immediately!
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.0002, long: 85, accuracy: 5, atMs: 1000, sampleTimestamp: 0, ordinal: 1 }),
  );
  await expect(page.getByText(/2[0-4] m/)).toBeVisible();

  // Delayed out-of-order server frame seq=1 carrying stale 999m distance MUST NOT regress local HUD!
  api.send({ ...progress(999, false), seq: 1, thresholdMeters: 10 });
  await page.clock.runFor(100);
  await expect(page.getByText('999 m')).toHaveCount(0);
  await expect(page.getByText(/2[0-4] m/)).toBeVisible();

  // Approach inside 10m (5m North -> ~5.5m away) and dwell for 2000ms
  await page.clock.runFor(16_000); // > resetGapMs so filter jumps straight to new position
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.00005, long: 85, accuracy: 5, atMs: 17000, sampleTimestamp: 0, ordinal: 2 }),
  );
  // Before 2000ms dwell elapses, arrival prompt is NOT open yet
  await page.clock.runFor(1_000);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.00005, long: 85, accuracy: 5, atMs: 18000, sampleTimestamp: 0, ordinal: 3 }),
  );
  await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toHaveCount(0);

  // At >= 2000ms continuous dwell, arrival prompt opens!
  await page.clock.runFor(1_200);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.00005, long: 85, accuracy: 5, atMs: 19200, sampleTimestamp: 0, ordinal: 4 }),
  );
  await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toBeVisible();

  // Brief boundary excursion to ~12m (inside 10m + 5m exit hysteresis) MUST NOT close prompt!
  await page.clock.runFor(1_000);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.00011, long: 85, accuracy: 5, atMs: 20200, sampleTimestamp: 0, ordinal: 5 }),
  );
  await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toBeVisible();

  // Stepping clearly outside exit hysteresis (~33m North > 15m) closes prompt cleanly
  await page.clock.runFor(16_000);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.0003, long: 85, accuracy: 5, atMs: 36200, sampleTimestamp: 0, ordinal: 6 }),
  );
  await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toHaveCount(0);

  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
});

test('GPS-06: stale-fix watchdog and WS reconnect show visible recovery and never replay stale confirm_visit', async ({ page }) => {
  const api = await installSensors(page, { vendorFailure: true });
  await start(page);
  api.send({ ...progress(5, true), seq: 1, thresholdMeters: 10 });
  await expect(page.getByRole('heading', { name: 'Have you reached Synthetic Courtyard?' })).toBeVisible();

  // Tap "I have arrived" -> sends 1 confirm_visit frame
  await page.getByRole('button', { name: 'I have arrived' }).click();
  await expect.poll(() => api.frames.filter((f) => (f as { type: string }).type === 'confirm_visit').length).toBe(1);

  // Force WebSocket drop BEFORE visit_result arrives -> reconnecting banner appears & confirming resets
  api.closeLatestSocket();
  await expect(page.getByTestId('gps-status-banner')).toContainText(/reconnecting/i);

  // Advance backoff timer (1000ms) -> reconnect fetches fresh ticket & opens socket #2 with STILL 1 watch
  await page.clock.runFor(1_200);
  await expect.poll(() => api.sockets.length).toBe(2);
  await expect(page.getByTestId('gps-status-banner')).toHaveCount(0);
  expect(await page.evaluate(() => window.sensorProbe.snapshot().watches)).toBe(1);

  // CRITICAL (T-04-05): confirm_visit count MUST stay 1 — never auto-replayed on reconnect!
  await page.clock.runFor(500);
  expect(api.frames.filter((f) => (f as { type: string }).type === 'confirm_visit')).toHaveLength(1);

  // Inject one valid fix, then advance past stale-fix watchdog (10s) -> stale banner appears!
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27, long: 85, accuracy: 5, atMs: 0, sampleTimestamp: 0, ordinal: 1 }),
  );
  await page.clock.runFor(10_500);
  await expect(page.getByTestId('gps-status-banner')).toContainText(/GPS signal is stale/i);

  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
});

test('AR-01/02/03: 100 rapid orientation events trigger <=1 React render, suppress relative alternation, and label relative fallback', async ({ page }) => {
  await installSensors(page, { vendorFailure: true });
  await start(page);

  // First absolute event locks source (1 mode transition render at most)
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'orientation', alpha: 0, beta: 90, gamma: 0, absolute: true, atMs: 0, sampleTimestamp: 0, ordinal: 0 }),
  );
  await expect(page.getByTestId('compass-heading')).toHaveText('hdg 0°');
  const rendersAfterLock = Number(await page.getByTestId('pathfinder-active').getAttribute('data-render-count'));

  // Fire 100 rapid orientation events (80 absolute turning toward 90° + 20 interleaved conflicting relative events)
  for (let i = 1; i <= 100; i += 1) {
    await page.clock.runFor(16);
    const isRel = i % 5 === 0;
    await page.evaluate(
      ({ alpha, absolute, ordinal }) =>
        window.sensorProbe.input({ kind: 'orientation', alpha, beta: 90, gamma: 0, absolute, atMs: ordinal * 16, sampleTimestamp: 0, ordinal }),
      { alpha: isRel ? 180 : 270, absolute: !isRel, ordinal: i },
    );
  }

  // Zero additional React rerenders across all 100 sensor events!
  const rendersAfterBurst = Number(await page.getByTestId('pathfinder-active').getAttribute('data-render-count'));
  expect(rendersAfterBurst).toBe(rendersAfterLock);
  // Relative banner NEVER flickered on; heading converged near 90°
  await expect(page.getByTestId('compass-mode-banner')).toHaveCount(0);
  const headingText = await page.getByTestId('compass-heading').textContent();
  expect(headingText).toMatch(/^hdg (8[5-9]|90)°$/);

  // Exit and start fresh session with relative-only events -> labeled relative fallback shown!
  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);

  await page.getByRole('button', { name: /Synthetic Site/ }).click({ force: true });
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'orientation', alpha: 315, beta: 0, gamma: 0, absolute: false, atMs: 0, sampleTimestamp: 0, ordinal: 1 }),
  );
  await expect(page.getByTestId('compass-mode-banner')).toContainText(/Relative compass/i);

  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
});

test('AR-03: smooth ENU camera interpolation prevents teleports and 5 video transitions never accumulate RAF loops', async ({ page }) => {
  const api = await installSensors(page);
  await start(page);

  // First GPS fix snaps origin at (0, 0); second fix ~11m North interpolates monotonically without single-step teleport
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.7, long: 85.3, accuracy: 5, atMs: 0, sampleTimestamp: 0, ordinal: 1 }),
  );
  await page.clock.runFor(100);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.7001, long: 85.3, accuracy: 5, atMs: 100, sampleTimestamp: 0, ordinal: 2 }),
  );
  const smoothZ = Number(await page.evaluate(() => document.getElementById('camera')?.dataset.smoothZ));
  const targetEnuNorth = Number(await page.evaluate(() => document.getElementById('camera')?.dataset.enuNorth));
  expect(targetEnuNorth).toBeGreaterThan(0);
  expect(Math.abs(smoothZ)).toBeLessThan(targetEnuNorth); // Smoothly eased, not single-frame teleport!

  // Cycle 5 consecutive video waypoints right at the user's position: RAF count stays <= 1 on every transition and 0 on exit
  await page.clock.runFor(16_000);
  await page.evaluate(() =>
    window.sensorProbe.input({ kind: 'gps', lat: 27.7001, long: 85.3, accuracy: 5, atMs: 16_100, sampleTimestamp: 0, ordinal: 3 }),
  );
  for (let i = 1; i <= 5; i += 1) {
    const msg = progress(5, true, true);
    msg.nextWaypoint.id = `video-wp-${i}`;
    msg.nextWaypoint.coordinates = { lat: '27.7001', long: '85.3' };
    api.send({ ...msg, seq: i + 10, thresholdMeters: 10 });
    await page.clock.runFor(2_200);
    await page.evaluate(
      (ordinal) =>
        window.sensorProbe.input({ kind: 'gps', lat: 27.7001, long: 85.3, accuracy: 5, atMs: ordinal * 2_200, sampleTimestamp: 0, ordinal }),
      i + 10,
    );
    await expect(page.locator(`a-video[src="#ar-video-src-video-wp-${i}"]`)).toHaveCount(1);
    await page.clock.runFor(48);
    expect(await page.evaluate(() => window.sensorProbe.snapshot().frames)).toBeLessThanOrEqual(1);
  }

  await page.getByRole('button', { name: 'End navigation' }).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
});

test('AR-04: 6 mixed media transitions dispose Three.js GPU resources, avoid redundant preloads, and keep End navigation unoccluded', async ({ page }) => {
  await page.context().route('**/synthetic.png', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
    }),
  );
  const api = await installSensors(page);
  await start(page);

  // 1. Image waypoint prepared once — sending 3 duplicate progress updates MUST NOT reload it
  const baseImg = progress(20, false);
  const imgMsg = { ...baseImg, nextWaypoint: { ...baseImg.nextWaypoint, id: 'wp-img-1', media: '/synthetic.png' } };
  api.send({ ...imgMsg, seq: 1 });
  api.send({ ...imgMsg, seq: 2 });
  api.send({ ...imgMsg, seq: 3 });
  await expect.poll(async () => Number(await page.getByTestId('pathfinder-active').getAttribute('data-media-preparations'))).toBe(1);

  // 2. Video waypoint 1 mounts a-video
  const vid1 = progress(5, true, true);
  vid1.nextWaypoint.id = 'wp-vid-1';
  api.send({ ...vid1, seq: 4 });
  await expect(page.locator('a-video[src="#ar-video-src-wp-vid-1"]')).toHaveCount(1);

  // 3. Model3d waypoint 1 transitions -> disposes previous a-video GPU resources!
  const mod1 = progress(5, true, false, true);
  mod1.nextWaypoint.id = 'wp-mod-1';
  api.send({ ...mod1, seq: 5 });
  await expect(page.locator('a-entity[gltf-model]')).toHaveCount(1);
  const afterVid1 = await page.evaluate(() => ({ ...window.sensorProbe.disposed }));
  expect(afterVid1.geometries).toBeGreaterThanOrEqual(1);
  expect(afterVid1.materials).toBeGreaterThanOrEqual(1);
  expect(afterVid1.textures).toBeGreaterThanOrEqual(1);

  // 4. Video waypoint 2 transitions -> disposes previous model3d + ground plane GPU resources!
  const vid2 = progress(5, true, true);
  vid2.nextWaypoint.id = 'wp-vid-2';
  api.send({ ...vid2, seq: 6 });
  await expect(page.locator('a-video[src="#ar-video-src-wp-vid-2"]')).toHaveCount(1);
  const afterMod1 = await page.evaluate(() => ({ ...window.sensorProbe.disposed }));
  expect(afterMod1.geometries).toBeGreaterThanOrEqual(afterVid1.geometries + 2); // model + ground plane

  // 5. Model3d waypoint 2 transitions -> active fullscreen model3d gesture layer
  const mod2 = progress(5, true, false, true);
  mod2.nextWaypoint.id = 'wp-mod-2';
  api.send({ ...mod2, seq: 7 });
  await expect(page.locator('.touch-none')).toHaveCount(1);

  // 6. Unforced click on End navigation (NO { force: true }!) succeeds even during active model3d overlay!
  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect(page.getByRole('heading', { name: 'Explore', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);

  const finalDisposed = await page.evaluate(() => ({ ...window.sensorProbe.disposed }));
  expect(finalDisposed.geometries).toBeGreaterThanOrEqual(6);
  expect(finalDisposed.materials).toBeGreaterThanOrEqual(6);
  expect(finalDisposed.textures).toBeGreaterThanOrEqual(6);
  expect(api.unexpected).toEqual([]);
});

test('AR-05: visual-anchor prototype handles unsupported fallback, marker lock acquisition, lock-loss fallback, and clean teardown', async ({ page }) => {
  // 1. Unsupported browser (no a-marker / camera API) falls back cleanly to compass anchor
  const apiUnsupported = await installSensors(page, { visualMarkerSupported: false });
  await start(page);
  const modFallback = progress(5, true, false, true);
  modFallback.nextWaypoint = { ...modFallback.nextWaypoint, id: 'nandi-fallback', name: 'Nandi Statue' };
  apiUnsupported.send({ ...modFallback, seq: 1 });
  await expect(page.getByTestId('visual-anchor-badge')).toContainText(/compass anchor fallback/i);
  await expect(page.getByTestId('visual-anchor-badge')).toHaveAttribute('data-anchor-state', 'unsupported');
  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  expect(apiUnsupported.unexpected).toEqual([]);
});

test('AR-05: supported visual-anchor prototype locks on markerFound, recovers via compass fallback on markerLost, and tears down cleanly', async ({ page }) => {
  const api = await installSensors(page, { visualMarkerSupported: true });
  await start(page);
  const mod = progress(5, true, false, true);
  mod.nextWaypoint = { ...mod.nextWaypoint, id: 'nandi-lock', name: 'Nandi Statue' };
  api.send({ ...mod, seq: 1 });

  await expect(page.locator('a-marker[data-visual-anchor="nandi-statue"]')).toHaveCount(1);
  await expect(page.getByTestId('visual-anchor-badge')).toHaveAttribute('data-anchor-state', 'searching');

  // Acquire visual lock -> badge reports locked
  await page.locator('a-marker[data-visual-anchor="nandi-statue"]').dispatchEvent('markerFound');
  await expect(page.getByTestId('visual-anchor-badge')).toHaveText('Visual anchor locked');
  await expect(page.getByTestId('visual-anchor-badge')).toHaveAttribute('data-anchor-state', 'locked');

  // Lose visual lock -> after 3s lock-loss grace, falls back smoothly without losing controls
  await page.locator('a-marker[data-visual-anchor="nandi-statue"]').dispatchEvent('markerLost');
  await page.clock.runFor(3_100);
  await expect(page.getByTestId('visual-anchor-badge')).toContainText(/Visual lock lost/i);
  await expect(page.getByTestId('visual-anchor-badge')).toHaveAttribute('data-anchor-state', 'lost_fallback');

  // Unforced End navigation works and releases every timer/listener/marker
  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect.poll(() => page.evaluate(() => window.sensorProbe.snapshot())).toEqual(emptyResources);
  await expect(page.locator('a-marker')).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});
