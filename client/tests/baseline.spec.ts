import { test, expect } from '@playwright/test';
import { deferred, installApi, json, user } from './helpers/api';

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
