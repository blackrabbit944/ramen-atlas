import { test, expect } from '@playwright/test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { createAuth, type Env } from '../worker/auth';
import { languages } from '../src/i18n';
import { googleAuthText } from '../src/components/google-auth-copy';

test('existing password accounts link only after sign-in and matching verified Google identity, retaining the same user', async () => {
  const origin = 'http://localhost:3000';
  const memory: Record<string, any[]> = { user: [], session: [], account: [], verification: [] };
  const options = createAuth({
    DB: {},
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'test-only-google-linking-secret-at-least-32-characters',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
  } as Env).options;
  const auth = betterAuth({
    ...options,
    database: memoryAdapter(memory),
    rateLimit: { enabled: false },
  });
  const context = await auth.$context;
  const provider = context.socialProviders[0];
  if (typeof provider === 'function') throw Error('Expected configured Google provider');
  // Only the external Google exchange is simulated. Account/session/linking code
  // uses the application's actual Better Auth options and in-memory test records.
  let providerEmail = 'owner@example.com';
  let providerVerified = true;
  provider.validateAuthorizationCode = async () => ({
    accessToken: 'test-only',
    scopes: ['openid', 'email', 'profile'],
  });
  provider.getUserInfo = async () => ({
    user: {
      name: 'Google name',
      email: providerEmail,
      emailVerified: providerVerified,
      image: 'https://example.com/google.png',
    },
    data: { sub: 'test-google-user' },
  });
  const owner = new Map<string, string>();
  const anonymous = new Map<string, string>();
  async function request(path: string, jar: Map<string, string>, body?: object) {
    const response = await auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return response;
  }
  async function start(path: string, jar: Map<string, string>) {
    const response = await request(path, jar, {
      provider: 'google',
      callbackURL: '/zh/link-google',
      errorCallbackURL: '/zh/login',
      disableRedirect: true,
    });
    expect(response.status).toBe(200);
    const url = new URL((await response.json()).url);
    return `/callback/google?code=test-only&state=${encodeURIComponent(url.searchParams.get('state')!)}`;
  }
  const signup = await request('/sign-up/email', owner, {
    email: 'owner@example.com',
    password: 'Owner-Test-2026!',
    name: 'Original name',
    username: 'original_owner',
    image: '/photos/original.png',
  });
  expect(signup.status).toBe(200);
  const original = (await signup.json()).user;
  expect(original.emailVerified).toBe(false);
  const blocked = await request(await start('/sign-in/social', anonymous), anonymous);
  expect(blocked.headers.get('location')).toContain('account_not_linked');
  expect(
    (await request('/link-social', anonymous, { provider: 'google', callbackURL: '/zh/me' }))
      .status,
  ).toBe(401);

  providerEmail = 'different@example.com';
  const mismatched = await request(await start('/link-social', owner), owner);
  expect(new URL(mismatched.headers.get('location')!, origin).searchParams.get('error')).toBe(
    'email_does_not_match',
  );
  providerEmail = 'owner@example.com';
  providerVerified = false;
  const unverified = await request(await start('/link-social', owner), owner);
  expect(unverified.headers.get('location')).toContain('unable_to_link_account');
  expect(
    (await (await request('/list-accounts', owner)).json()).map((a: any) => a.providerId),
  ).toEqual(['credential']);

  providerVerified = true;
  const linked = await request(await start('/link-social', owner), owner);
  expect(new URL(linked.headers.get('location')!, origin).pathname).toBe('/zh/link-google');
  const accounts = await (await request('/list-accounts', owner)).json();
  expect(accounts.map((a: any) => a.providerId).sort()).toEqual(['credential', 'google']);
  expect(accounts.every((a: any) => a.userId === original.id)).toBe(true);
  const signedIn = await request(await start('/sign-in/social', anonymous), anonymous);
  expect(new URL(signedIn.headers.get('location')!, origin).searchParams.has('error')).toBe(false);
  const session = await (await request('/get-session', anonymous)).json();
  expect(session.user).toMatchObject({
    id: original.id,
    name: original.name,
    username: original.username,
    image: original.image,
  });

  const pending = await start('/link-social', owner);
  await request('/sign-out', owner, {});
  const expired = await request(pending, owner);
  expect(expired.headers.get('location')).toContain('unable_to_link_account');
});

test('OAuth errors guide existing accounts to email verification without a Google linking button', async ({
  page,
  request,
}) => {
  await page.route('**/api/config', (r) =>
    r.fulfill({ json: { google: true, emailVerification: true } }),
  );
  await page.route('**/api/auth/get-session*', (r) => r.fulfill({ json: null }));
  for (const lang of languages) {
    await page.goto(`/${lang}/login?error=account_not_linked`);
    await expect(page.getByRole('status')).toHaveText(googleAuthText(lang, 'needsLink'));
    await expect(page.locator('input[name=password]')).toBeVisible();
    await expect(page.locator('input[name=email]')).toBeVisible();
  }
  const redirect = await request.get('/api/auth/error?error=account_not_linked', {
    maxRedirects: 0,
    headers: { 'Accept-Language': 'zh-CN' },
  });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers().location).toContain('/zh/login?error=account_not_linked');
  await page.goto('/zh/link-google');
  await expect(page).toHaveURL('/zh/verify-email');
  await expect(
    page.locator('#main').getByRole('link', { name: '登录', exact: true }),
  ).toHaveAttribute('href', '/zh/login?next=/zh/verify-email');
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: { id: 'preview', userId: 'preview', expiresAt: '2027-01-01T00:00:00Z' },
        user: {
          id: 'preview',
          name: 'Preview',
          username: 'preview',
          email: 'owner@example.com',
          emailVerified: false,
        },
      },
    }),
  );
  await page.goto('/zh/login?error=account_not_linked');
  await expect(page).toHaveURL('/zh/verify-email');
  await expect(page.getByRole('button', { name: '发送验证邮件', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '关联 Google 账号', exact: true })).toHaveCount(0);
});
