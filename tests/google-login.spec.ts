import { test, expect } from '@playwright/test';

test('registration waits for verification configuration before choosing its destination', async ({
  page,
}) => {
  let releaseConfig!: () => void;
  const configurationReady = new Promise<void>((resolve) => (releaseConfig = resolve));
  await page.route('**/api/config', async (route) => {
    await configurationReady;
    await route.fulfill({ json: { google: false, emailVerification: true, sample: false } });
  });
  await page.route('**/api/auth/sign-up/email', (route) =>
    route.fulfill({
      json: {
        token: 'local-test-session',
        user: { id: 'local-test', email: 'test@example.com', emailVerified: false },
      },
    }),
  );
  await page.goto('/en/register?next=%2Fen%2Fshops%2Fafuri-ebisu%23checkin');
  const submit = page.getByRole('button', { name: 'Create account', exact: true });
  await expect(submit).toBeDisabled();
  releaseConfig();
  await expect(submit).toBeEnabled();
  await page.getByLabel('Username', { exact: true }).fill('configuration_test');
  await page.getByLabel('Email', { exact: true }).fill('test@example.com');
  await page.getByLabel('Password', { exact: true }).fill('local-test-password');
  await submit.click();
  await expect(page).toHaveURL('/en/verify-email');
});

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
