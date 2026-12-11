import { expect, test } from '@playwright/test';

test.describe('SEO metadata, favicons, and dynamic page titles', () => {
  test('sets route-specific titles, descriptions, canonicals, and Open Graph tags on navigation', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page).toHaveTitle('Sign In | ARadhana');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /Sign in to ARadhana/,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://aradhana.siggold.com/login',
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://aradhana.siggold.com/og-image.png',
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );

    await page.getByRole('link', { name: 'Join ARadhana' }).click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page).toHaveTitle('Join ARadhana | ARadhana');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://aradhana.siggold.com/register',
    );
  });

  test('serves all favicon, PWA, Open Graph, robots, and sitemap assets cleanly', async ({
    request,
  }) => {
    for (const asset of [
      '/favicon.ico',
      '/favicon-16x16.png',
      '/favicon-32x32.png',
      '/apple-touch-icon.png',
      '/icon-192.png',
      '/icon-512.png',
      '/og-image.png',
      '/site.webmanifest',
      '/robots.txt',
      '/sitemap.xml',
    ]) {
      const res = await request.get(asset);
      expect(res.status(), `${asset} should return 200`).toBe(200);
      const body = await res.body();
      expect(body.byteLength, `${asset} should be non-empty`).toBeGreaterThan(0);
    }
  });
});
