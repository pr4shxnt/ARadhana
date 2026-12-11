import { expect, test } from '@playwright/test';

test.describe('Continue with Google UI flows', () => {
  test('Login page "Continue with Google" navigates to /auth/google?from=login and renders OAuth errors', async ({
    page,
  }) => {
    await page.route('**/v1/api/auth/google*', async (route) => {
      const url = new URL(route.request().url());
      expect(url.pathname).toBe('/v1/api/auth/google');
      expect(url.searchParams.get('from')).toBe('login');
      await route.fulfill({
        status: 302,
        headers: {
          location: `${url.origin}/login?oauth_error=cancelled`,
        },
      });
    });

    await page.goto('/login');
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    await expect(page).toHaveURL(/\/login\?oauth_error=cancelled$/);
    await expect(
      page.getByText('Google sign-in was cancelled. You can try again anytime.'),
    ).toBeVisible();
  });

  test('Register page "Sign up with Google" navigates to /auth/google?from=register and renders OAuth errors', async ({
    page,
  }) => {
    await page.route('**/v1/api/auth/google*', async (route) => {
      const url = new URL(route.request().url());
      expect(url.pathname).toBe('/v1/api/auth/google');
      expect(url.searchParams.get('from')).toBe('register');
      await route.fulfill({
        status: 302,
        headers: {
          location: `${url.origin}/register?oauth_error=not_configured`,
        },
      });
    });

    await page.goto('/register');
    await page.getByRole('button', { name: 'Sign up with Google' }).click();

    await expect(page).toHaveURL(/\/register\?oauth_error=not_configured$/);
    await expect(
      page.getByText(/Google sign-in is not configured on this server yet/),
    ).toBeVisible();
  });
});
