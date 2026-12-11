import { test, expect } from '@playwright/test';
import { deferred, installApi, installSession, json, user } from './helpers/api';

declare global {
  interface Window {
    loggerProbe: { error(): void; active(): number; started: number; cleared: number };
  }
}

for (const refreshSucceeds of [true, false]) {
  test(`auth tracer ${refreshSucceeds ? 'retries once and renders protected page' : 'failed refresh redirects without a retry loop'}`, async ({ page, context }) => {
    const refreshRequested = deferred();
    const releaseRefresh = deferred();
    let meRequests = 0;
    const api = await installApi(context, async (route, call) => {
      if (call.path === '/auth/me' && call.method === 'GET') {
        meRequests += 1;
        await json(route, meRequests === 1 ? 401 : 200,
          meRequests === 1 ? { error: 'Unauthorized' } : { user });
      } else if (call.path === '/auth/refresh' && call.method === 'POST') {
        refreshRequested.release();
        await releaseRefresh.promise;
        await json(route, refreshSucceeds ? 200 : 401,
          refreshSucceeds ? { message: 'Token refreshed' } : { error: 'Invalid or expired refresh token' });
      } else {
        api.unexpected.push(`${call.method} ${call.path}`);
        await json(route, 500, { error: 'Unexpected test API request' });
      }
    });

    try {
      await page.goto('/settings');
      await refreshRequested.promise;
      expect(api.calls).toEqual([
        { method: 'GET', path: '/auth/me' },
        { method: 'POST', path: '/auth/refresh' },
      ]);
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toHaveCount(0);
      releaseRefresh.release();
      if (refreshSucceeds) {
        await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
        await expect(page).toHaveURL('/settings');
      } else {
        await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
        await expect(page).toHaveURL('/login');
      }
      // A completed application navigation settles React/RTK effects without timing sleeps.
      await page.waitForLoadState('networkidle');
      expect(api.calls).toEqual(refreshSucceeds ? [
        { method: 'GET', path: '/auth/me' },
        { method: 'POST', path: '/auth/refresh' },
        { method: 'GET', path: '/auth/me' },
      ] : [
        { method: 'GET', path: '/auth/me' },
        { method: 'POST', path: '/auth/refresh' },
      ]);
      expect(api.unexpected).toEqual([]);
    } finally {
      releaseRefresh.release();
    }
  });
}

for (const role of ['user', 'admin'] as const) {
  test(`auth ${role} is redirected away from the other role's route`, async ({ page, context }) => {
    const api = await installSession(context, role);
    await page.goto(role === 'user' ? '/admin/waypoint-logger' : '/profile');
    await expect(page).toHaveURL(role === 'user' ? '/dashboard' : '/admin');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(api.unexpected).toEqual([]);
    expect(api.calls.some((call) => call.path === '/user/profile')).toBe(false);
  });
}

for (const succeeds of [true, false]) {
  test(`auth login form ${succeeds ? 'navigates on success' : 'shows rejected credentials'}`, async ({ page, context }) => {
    const api = await installSession(context);
    api.state.authenticated = false;
    api.state.rejectLogin = !succeeds;
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-test-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (succeeds) {
      await expect(page).toHaveURL('/dashboard');
      await expect(page.getByRole('heading', { name: 'Baseline Visitor', exact: true })).toBeVisible();
    } else {
      await expect(page.getByText('Invalid credentials', { exact: true })).toBeVisible();
      await expect(page).toHaveURL('/login');
    }
    await page.waitForLoadState('networkidle');
    expect(api.calls.filter((call) => call.path === '/auth/login')).toHaveLength(1);
    expect(api.unexpected).toEqual([]);
  });
}

test('profile preserves draft through failed save refetch, cancel/reopen resets, then saves and signs out', async ({ page, context }) => {
  const api = await installSession(context);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Baseline Visitor');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(user.email);
  await page.getByLabel('Name', { exact: true }).fill('My Unsaved Draft');
  await page.getByLabel('Email', { exact: true }).fill('draft@example.test');
  api.state.rejectSave = true;
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Email already in use', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Latest Visitor', exact: true })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('My Unsaved Draft');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('draft@example.test');
  expect(api.calls.filter((call) => call.path === '/user/profile' && call.method === 'GET').length).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Latest Visitor');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('latest@example.test');
  await expect(page.getByText('Email already in use', { exact: true })).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('Saved Visitor');
  api.state.rejectSave = false;
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Saved Visitor', exact: true })).toBeVisible();
  expect(api.state.saves).toEqual([
    { name: 'My Unsaved Draft', email: 'draft@example.test', avatar: null, username: user.username, phone: user.phone },
    { name: 'Saved Visitor', email: 'latest@example.test', avatar: null, username: user.username, phone: user.phone },
  ]);
  await page.getByRole('button', { name: /Sign out.*Log in again/ }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(api.calls.filter((call) => call.path === '/auth/logout')).toHaveLength(1);
  expect(api.unexpected).toEqual([]);
});

test('logger unsupported geolocation retains visible feedback', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'geolocation', { value: undefined, configurable: true });
    Reflect.deleteProperty(Navigator.prototype, 'geolocation');
  });
  const api = await installSession(context, 'admin');
  await page.goto('/admin/waypoint-logger');
  await expect(page.getByText('GPS error: Geolocation unsupported', { exact: true })).toBeVisible();
  expect(api.unexpected).toEqual([]);
});

test('logger callback error is visible and navigation clears every owned watch', async ({ page, context }) => {
  await context.addInitScript(() => {
    const active = new Map<number, PositionErrorCallback | undefined>();
    let nextId = 0;
    const probe = {
      started: 0, cleared: 0,
      active: () => active.size,
      error: () => active.forEach((callback) => callback?.({
        code: 1, message: 'Synthetic permission denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3,
      })),
    };
    Object.defineProperty(navigator, 'geolocation', { value: {
      watchPosition: (_success: PositionCallback, error?: PositionErrorCallback) => {
        const id = ++nextId;
        active.set(id, error);
        probe.started += 1;
        return id;
      },
      clearWatch: (id: number) => { if (active.delete(id)) probe.cleared += 1; },
    }, configurable: true });
    Object.assign(window, { loggerProbe: probe });
  });
  const api = await installSession(context, 'admin');
  await page.goto('/admin/waypoint-logger');
  await expect(page.getByText('Waiting for GPS fix...', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.loggerProbe.error();
  });
  await expect(page.getByText('GPS error: Synthetic permission denied', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
  await expect(page).toHaveURL('/admin');
  await expect.poll(() => page.evaluate(() => {
    const probe = window.loggerProbe;
    return { active: probe.active(), started: probe.started, cleared: probe.cleared };
  })).toEqual({ active: 0, started: 2, cleared: 2 });
  expect(api.unexpected).toEqual([]);
});
