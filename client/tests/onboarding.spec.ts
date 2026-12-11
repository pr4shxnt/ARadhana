import { test, expect } from '@playwright/test';
import { installSession } from './helpers/api';

test('shared onboarding prefills an incomplete profile instead of showing the dashboard', async ({ page, context }) => {
  const api = await installSession(context);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue(api.state.profile.name);
});
