import { test, expect } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import { installApi, installSession, json } from './helpers/api';

async function setup(context: BrowserContext) {
  const state = {
    authenticated: true, rejectSave: false, failLoad: false,
    profile: { id: 'new-user', role: 'user', name: 'New Explorer', email: 'visitor@example.test', avatar: null as string | null, username: null as string | null, phone: null as string | null, onboardingCompletedAt: null as string | null },
    registration: null as Record<string, string> | null,
  };
  const api = await installApi(context, async (route, call) => {
    if (call.path === '/auth/me') await json(route, state.failLoad ? 503 : state.authenticated ? 200 : 401, state.failLoad ? { error: 'Try again' } : state.authenticated ? { user: state.profile } : { error: 'Unauthorized' });
    else if (call.path === '/auth/refresh') await json(route, 401, { error: 'Unauthorized' });
    else if (call.path === '/auth/logout') { state.authenticated = false; await json(route, 200, {}); }
    else if (call.path === '/auth/register') {
      state.registration = route.request().postDataJSON() as Record<string, string>;
      state.profile = { ...state.profile, ...state.registration };
      await json(route, 201, { message: 'Account created', user: state.profile });
    } else if (call.path === '/auth/login') { state.authenticated = true; await json(route, 200, { message: 'Logged in' }); }
    else if (call.path === '/user/onboarding') {
      if (state.rejectSave) await json(route, 409, { error: 'Username is already taken' });
      else {
        const body = route.request().postDataJSON() as { name: string; username: string; phone: string };
        state.profile = { ...state.profile, ...body, username: body.username.toLowerCase(), phone: body.phone.replace(/[\s-]/g, ''), onboardingCompletedAt: '2026-12-11T12:00:00Z' };
        await json(route, 200, { message: 'Profile complete', user: state.profile });
      }
    } else if (call.path === '/user-progress/summary') await json(route, 200, { user: state.profile, trips: [] });
    else if (call.path === '/user/points') await json(route, 200, { total: 0 });
    else { api.unexpected.push(`${call.method} ${call.path}`); await json(route, 500, {}); }
  });
  return { state, api };
}

test('shared onboarding prefills an incomplete profile instead of showing the dashboard', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const { state, api } = await setup(context);
  await page.goto('/explore');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue(state.profile.name);
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('readonly', '');
  expect(api.unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('shared onboarding saves normal signup values, prefills them after login and persists across reload', async ({ page, context }) => {
  const { state, api } = await setup(context);
  state.authenticated = false;
  await page.goto('/register');
  await page.getByLabel('Full Name', { exact: true }).fill('Normal Explorer');
  await page.getByLabel('Username', { exact: true }).fill('normal_explorer');
  await page.getByLabel('Phone Number', { exact: true }).fill('+977 9801234567');
  await page.getByLabel('Email Address', { exact: true }).fill('normal@example.test');
  await page.locator('#password').fill('test-password');
  await page.locator('#confirmPassword').fill('test-password');
  await page.getByRole('button', { name: 'Submit Application' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(state.registration).toMatchObject({ username: 'normal_explorer', phone: '+977 9801234567' });
  await page.getByLabel('Email Address').fill('normal@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Full name')).toHaveValue('Normal Explorer');
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('normal_explorer');
  await expect(page.getByLabel('Phone number', { exact: true })).toHaveValue('+977 9801234567');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(state.profile.phone).toBe('+9779801234567');
  expect(api.unexpected).toEqual([]);
});

test('shared onboarding prefills Google data, retains conflict drafts and saves missing details', async ({ page, context }) => {
  const { state, api } = await setup(context);
  state.profile.name = 'Google Explorer';
  state.profile.email = 'google@example.test';
  state.profile.avatar = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="gray"/></svg>';
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Full name')).toHaveValue('Google Explorer');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('google@example.test');
  await expect(page.getByRole('img', { name: 'Your profile photo' })).toBeVisible();
  await page.getByLabel('Username', { exact: true }).fill('My_Google_Name');
  await page.getByLabel('Phone number', { exact: true }).fill('+977 9812345678');
  state.rejectSave = true;
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('Username is already taken');
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('My_Google_Name');
  await expect(page.getByLabel('Phone number', { exact: true })).toHaveValue('+977 9812345678');
  state.rejectSave = false;
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(api.unexpected).toEqual([]);
});

test('shared onboarding provides loading retry and clears account drafts after sign out', async ({ page, context }) => {
  const { state } = await setup(context);
  state.failLoad = true;
  await page.goto('/onboarding');
  await expect(page.getByRole('alert')).toContainText('couldn’t load');
  state.failLoad = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByLabel('Username', { exact: true }).fill('unsaved_draft');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  state.profile = { ...state.profile, id: 'another-user', name: 'Another Explorer', email: 'another@example.test' };
  await page.getByLabel('Email Address').fill('another@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Full name')).toHaveValue('Another Explorer');
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('');
});

test('shared onboarding keeps anonymous users on login and admins on their own home', async ({ page, context }) => {
  const api = await installSession(context, 'admin');
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/admin$/);
  api.state.authenticated = false;
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/login$/);
  expect(api.unexpected).toEqual([]);
});

test('shared onboarding saved username and phone remain editable in the profile', async ({ page, context }) => {
  const api = await installSession(context);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('baseline_visitor');
  await page.getByLabel('Username', { exact: true }).fill('changed_name');
  await page.getByLabel('Phone number', { exact: true }).fill('+9779812345678');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('changed_name', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('+9779812345678', { exact: true })).toBeVisible();
  expect(api.unexpected).toEqual([]);
});

for (const dark of [false, true]) {
  test(`shared onboarding mobile and desktop layout ${dark ? 'dark' : 'light'}`, async ({ page, context }) => {
    await setup(context);
    await page.addInitScript((isDark) => localStorage.setItem('theme', isDark ? 'dark' : 'light'), dark);
    for (const [width, height, label] of [[375, 812, 'mobile'], [1280, 900, 'desktop']] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/onboarding');
      await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible();
      await expect(page.getByLabel('Full name')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole('button', { name: 'Save and continue' }).scrollIntoViewIfNeeded();
      expect((await page.getByRole('button', { name: 'Save and continue' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `/tmp/aradhana-onboarding-${label}-${dark ? 'dark' : 'light'}.png`, fullPage: true });
    }
  });
}
