import { test, expect } from './helpers/test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { createAuth, type Env } from '../worker/auth';
import { emailVerificationEnabled, verificationMessage } from '../worker/email';
import { languages } from '../src/i18n';
import { verificationText } from '../src/components/email-verification-copy';

test('local Worker sends verification through the Cloudflare email simulator', async ({
  request,
}) => {
  test.skip(Boolean(process.env.ATLAS_TEST_URL), 'Never send test mail to a production service');
  const config = await (await request.get('/api/config')).json();
  expect(config.emailVerification).toBe(true);
  const username = `verify_${Date.now()}`;
  const email = `${username}@example.invalid`;
  const headers = { Origin: 'http://127.0.0.1:8787' };
  const signup = await request.post('/api/auth/sign-up/email', {
    headers,
    data: { email, username, name: 'Local verification test', password: 'Local-Verify-Test-2026!' },
  });
  expect(signup.status()).toBe(200);
  const send = await request.post('/api/auth/send-verification-email', {
    headers,
    data: { email, callbackURL: '/zh/verify-email' },
  });
  expect(send.status()).toBe(200);
  expect(await send.json()).toEqual({ status: true });
});

test('Cloudflare verification email marks only its owner verified and enables same-email Google linking', async () => {
  const origin = 'http://localhost:3000';
  const messages: EmailMessageBuilder[] = [];
  const env = {
    DB: {},
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'test-email-verification-secret-more-than-32-characters',
    EMAIL_VERIFICATION_ENABLED: 'true',
    AUTH_EMAIL_FROM: 'ramen@example.com',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    EMAIL: {
      send: async (message: EmailMessageBuilder) => {
        messages.push(message);
        return { messageId: 'test-only' };
      },
    },
  } as Env;
  expect(emailVerificationEnabled({ ...env, EMAIL_VERIFICATION_ENABLED: 'false' })).toBe(false);
  expect(emailVerificationEnabled({ ...env, EMAIL: undefined })).toBe(false);
  const auth = betterAuth({
    ...createAuth(env).options,
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    rateLimit: { enabled: false },
  });
  const jar = new Map<string, string>();
  async function request(path: string, body?: object, cookies = jar) {
    const response = await auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const i = pair.indexOf('=');
      cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return response;
  }
  const signup = await request('/sign-up/email', {
    email: 'owner@example.com',
    password: 'Verify-Test-2026!',
    name: 'Original',
    username: 'email_owner',
  });
  expect(signup.status).toBe(200);
  const original = (await signup.json()).user;
  expect(messages).toHaveLength(0);
  const other = await request('/send-verification-email', {
    email: 'other@example.com',
    callbackURL: '/zh/verify-email',
  });
  expect(other.status).toBe(400);
  expect(messages).toHaveLength(0);
  const send = await request('/send-verification-email', {
    email: 'owner@example.com',
    callbackURL: '/zh/verify-email',
  });
  expect(send.status).toBe(200);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    to: 'owner@example.com',
    subject: verificationText('zh', 'subject'),
    from: { name: 'Tokyo Ramen Atlas', email: 'ramen@example.com' },
  });
  const link = new URL(messages[0].text!.split('\n\n')[1]);
  expect(link.origin).toBe(origin);
  expect(link.pathname).toBe('/api/auth/verify-email');
  const invalid = await request(
    '/verify-email?token=invalid-test-token&callbackURL=/zh/verify-email',
  );
  expect(invalid.headers.get('location')).toContain('error=');
  expect((await (await request('/get-session')).json()).user.emailVerified).toBe(false);
  const verified = await request(link.pathname.replace('/api/auth', '') + link.search);
  expect(new URL(verified.headers.get('location')!, origin).pathname).toBe('/zh/verify-email');
  expect((await (await request('/get-session')).json()).user).toMatchObject({
    id: original.id,
    emailVerified: true,
    username: original.username,
  });

  const provider = (await auth.$context).socialProviders[0];
  if (typeof provider === 'function') throw Error('Expected Google provider');
  provider.validateAuthorizationCode = async () => ({ accessToken: 'test-only' });
  provider.getUserInfo = async () => ({
    user: { name: 'Google name', email: 'owner@example.com', emailVerified: true },
    data: { sub: 'verified-owner' },
  });
  const anonymous = new Map<string, string>();
  const oauth = await request(
    '/sign-in/social',
    { provider: 'google', callbackURL: '/zh/me', disableRedirect: true },
    anonymous,
  );
  const state = new URL((await oauth.json()).url).searchParams.get('state')!;
  const callback = await request(
    `/callback/google?code=test-only&state=${encodeURIComponent(state)}`,
    undefined,
    anonymous,
  );
  expect(new URL(callback.headers.get('location')!, origin).pathname).toBe('/zh/me');
  expect((await (await request('/get-session', undefined, anonymous)).json()).user.id).toBe(
    original.id,
  );

  for (const lang of languages) {
    const message = verificationMessage(
      'owner@example.com',
      `${origin}/api/auth/verify-email?token=test-only&callbackURL=/${lang}/verify-email`,
      'ramen@example.com',
    );
    expect(message.subject).toBe(verificationText(lang, 'subject'));
    expect(message.html).toContain('&amp;callbackURL=');
  }
});

test('verification page handles disabled sending, success, cooldown and expired links', async ({
  page,
}) => {
  let enabled = false;
  let verified = false;
  await page.route('**/api/config', (r) =>
    r.fulfill({ json: { google: true, emailVerification: enabled } }),
  );
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: { id: 'preview', userId: 'preview', expiresAt: '2027-01-01T00:00:00Z' },
        user: {
          id: 'preview',
          name: 'Preview',
          username: 'preview',
          email: 'owner@example.com',
          emailVerified: verified,
        },
      },
    }),
  );
  await page.route('**/api/auth/send-verification-email', (r) =>
    r.fulfill({ json: { status: true } }),
  );
  await page.goto('/zh/verify-email');
  await expect(
    page.getByText(verificationText('zh', 'unavailable'), { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '发送验证邮件', exact: true })).toHaveCount(0);
  enabled = true;
  await page.reload();
  const pending = page.waitForRequest((r) => r.url().endsWith('/api/auth/send-verification-email'));
  await page.getByRole('button', { name: '发送验证邮件', exact: true }).click();
  expect((await pending).postDataJSON()).toEqual({
    email: 'owner@example.com',
    callbackURL: '/zh/verify-email',
  });
  await expect(page.getByRole('status')).toHaveText(verificationText('zh', 'sent'));
  await expect(page.getByRole('button', { name: /发送验证邮件/ })).toBeDisabled();
  await page.goto('/zh/verify-email?error=token_expired');
  await expect(page.getByRole('alert')).toHaveText(verificationText('zh', 'invalid'));
  verified = true;
  await page.reload();
  await expect(page.getByRole('status')).toHaveText(verificationText('zh', 'verified'));
  await expect(page.getByRole('alert')).toHaveCount(0);
});
