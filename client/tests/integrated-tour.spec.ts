import { test, expect } from '@playwright/test';

interface GeoProbe {
  watches: number;
  emitFix(lat: number, long: number, accuracy?: number): void;
  emitHeading(alpha: number): void;
}

declare global {
  interface Window {
    __e2eGeo: GeoProbe;
  }
}

test('VAL-01 full-stack integrated tour: real login -> single-watch live WS tour -> quiz -> redeem -> reset once-ever against PostgreSQL', async ({ page }) => {
  // Stub ONLY local vendor scripts (no real webcam in headless Chromium);
  // EVERY API call and WebSocket frame hits the REAL PostgreSQL-backed EFC server!
  await page.context().route('**/vendor/**', (route) => route.abort('failed'));

  // Minimal geolocation + compass injector (real clock & real network!)
  await page.addInitScript(() => {
    const callbacks = new Map<number, PositionCallback>();
    let nextId = 0;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(success: PositionCallback) {
          const id = ++nextId;
          callbacks.set(id, success);
          return id;
        },
        clearWatch(id: number) {
          callbacks.delete(id);
        },
      },
    });
    Object.defineProperty(DeviceOrientationEvent, 'requestPermission', {
      configurable: true,
      value: () => Promise.resolve('granted'),
    });
    window.__e2eGeo = {
      get watches() {
        return callbacks.size;
      },
      emitFix(lat: number, long: number, accuracy = 5) {
        const pos = {
          coords: {
            latitude: lat,
            longitude: long,
            accuracy,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        } as GeolocationPosition;
        for (const cb of callbacks.values()) cb(pos);
      },
      emitHeading(alpha: number) {
        const ev = new Event('deviceorientationabsolute');
        Object.assign(ev, { alpha, beta: 90, gamma: 0, absolute: true });
        window.dispatchEvent(ev);
      },
    };
  });

  // 1. Real login through React LoginPage against PostgreSQL
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill('integrated@aradhana.test');
  await page.getByLabel(/Password/i).fill('IntegratedPass123!');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  // 2. Navigate to Explore and start the seeded PostgreSQL tour
  await page.goto('/explore');
  await expect(page.getByText('Integrated Heritage Walk')).toBeVisible();
  await page.getByRole('button', { name: /Integrated Heritage Walk/ }).click();
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__e2eGeo.watches)).toBe(1);

  await page.evaluate(() => window.__e2eGeo.emitHeading(0));

  // 3. Walk & dwell (2.1s) at each of the 3 checkpoints and confirm over real WS -> PostgreSQL
  const stops = [
    { name: 'E2E Start Gate', lat: 27.702, long: 85.348 },
    { name: 'E2E Courtyard Milestone', lat: 27.7022, long: 85.348 },
    { name: 'E2E Temple End', lat: 27.7024, long: 85.348 },
  ];

  const walkAndConfirm = async (stop: { name: string; lat: number; long: number }) => {
    const prompt = page.getByRole('heading', { name: `Have you reached ${stop.name}?` });
    // Feed realistic ~1.4 Hz GPS fixes as visitor approaches and dwells >= 2s at the stop
    for (let step = 0; step < 8; step += 1) {
      await page.waitForTimeout(750);
      await page.evaluate(({ lat, long }) => window.__e2eGeo.emitFix(lat, long, 5), stop);
      if (await prompt.isVisible()) break;
    }
    await expect(prompt).toBeVisible();
    await page.getByRole('button', { name: 'I have arrived' }).click();
    await expect(prompt).toHaveCount(0);
  };

  for (const stop of stops) {
    await walkAndConfirm(stop);
  }

  // Tour complete! (Earned milestone 10 + place_complete 20 = 30 AR points)
  await expect(page.getByRole('heading', { name: 'Trip complete!' })).toBeVisible();
  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect.poll(() => page.evaluate(() => window.__e2eGeo.watches)).toBe(0);

  // 4. Explore card now shows Badge earned + Give quiz -> complete 5/5 quiz (+35 AR points -> total 65)
  await expect(page.getByText('Badge earned')).toBeVisible();
  await page.getByRole('button', { name: 'Give quiz' }).click();
  await expect(page).toHaveURL(/\/quiz\//);
  await expect(page.getByRole('heading', { name: 'Place quiz' })).toBeVisible();

  const correctLabels = ['Q1 Alpha', 'Q2 Beta', 'Q3 Gamma', 'Q4 Delta', 'Q5 Alpha'];
  for (const label of correctLabels) {
    await page.getByRole('button', { name: label, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByRole('heading', { name: '5 of 5 correct' })).toBeVisible();
  await expect(page.getByText('+35 AR points')).toBeVisible();

  // 5. Navigate to Redeem page (balance 65) and redeem 'Canteen tea voucher' (30 pts -> 35 pts)
  await page.goto('/redeem');
  await expect(page.getByText('65', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '30 pts' }).click();
  await page.getByRole('button', { name: 'Redeem', exact: true }).first().click();
  await expect(page.getByText('35', { exact: true })).toBeVisible();

  // 6. Reset progress via Revisit -> re-confirm first 2 stops -> balance remains 35 (once-ever!)
  await page.goto('/explore');
  await page.getByRole('button', { name: 'Revisit' }).click();
  await expect(page.getByRole('button', { name: 'End navigation' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__e2eGeo.watches)).toBe(1);

  for (const stop of stops.slice(0, 2)) {
    await walkAndConfirm(stop);
  }
  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect.poll(() => page.evaluate(() => window.__e2eGeo.watches)).toBe(0);

  await page.goto('/redeem');
  await expect(page.getByText('35', { exact: true })).toBeVisible();
});
