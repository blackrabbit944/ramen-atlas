import { test, expect } from '@playwright/test';

test('configured Google login sends localized destinations and shows failures without exposing secrets', async ({
  page,
}) => {
  await page.route('**/api/config', (r) => r.fulfill({ json: { google: true, sample: false } }));
  await page.route('**/api/auth/sign-in/social', (r) =>
    r.fulfill({ status: 503, json: { code: 'SERVER_ERROR', message: 'Provider unavailable' } }),
  );
  for (const route of ['login', 'register']) {
    await page.goto(`/zh/${route}?next=${encodeURIComponent('/zh/shops/nakiryu#checkin')}`);
    const button = page.getByRole('button', { name: '通过 Google 继续', exact: true });
    await expect(button).toBeVisible();
    const request = page.waitForRequest((r) => r.url().endsWith('/api/auth/sign-in/social'));
    await button.click();
    expect((await request).postDataJSON()).toMatchObject({
      provider: 'google',
      callbackURL: '/zh/shops/nakiryu#checkin',
    });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(button).toBeEnabled();
  }
  await page.route('**/api/config', (r) => r.fulfill({ json: { google: false, sample: false } }));
  await page.goto('/zh/login');
  await expect(page.getByRole('button', { name: '通过 Google 继续', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
});
