import { test, expect } from '@playwright/test';
import { installApi, json } from './helpers/api';

test('shared onboarding prefills an incomplete profile instead of showing the dashboard', async ({ page, context }) => {
  const user = { id: 'new-user', role: 'user', name: 'New Explorer', email: 'visitor@example.test', username: null, phone: null, onboardingCompletedAt: null };
  await installApi(context, async (route, call) => {
    if (call.path === '/auth/me') await json(route, 200, { user });
    else await json(route, 200, {});
  });
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue(user.name);
});
