import { test, expect } from './helpers/test';
import { readFileSync } from 'node:fs';
import { languages, t } from '../src/i18n';
import { accountText } from '../src/components/account-copy';
import { verificationText } from '../src/components/email-verification-copy';
const origin = 'http://127.0.0.1:8787';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test('username edits reject duplicates, normalize case and retain the user, checkins and wants', async ({
  page,
  playwright,
}) => {
  const headers = { Origin: origin, 'cf-connecting-ip': `192.0.2.${(Date.now() % 200) + 1}` };
  const old = `profile_${Date.now()}`;
  const otherName = `taken_${Date.now()}`;
  const next = `renamed_${Date.now()}`;
  const signup = await page.request.post('/api/auth/sign-up/email', {
    headers,
    data: {
      name: 'Original',
      username: old,
      email: `${old}@example.com`,
      password: 'Username-Test-2026!',
    },
  });
  expect(signup.status()).toBe(200);
  const original = (await signup.json()).user;
  const other = await playwright.request.newContext({ baseURL: origin });
  try {
    expect(
      (
        await other.post('/api/auth/sign-up/email', {
          headers,
          data: {
            name: 'Other',
            username: otherName,
            email: `${otherName}@example.com`,
            password: 'Username-Test-2026!',
          },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.post('/api/checkins', {
          headers,
          data: { shop_id: 'nakiryu', rating: 5, comment: 'Keep my journal' },
        })
      ).status(),
    ).toBe(201);
    expect(
      (await page.request.post('/api/wants', { headers, data: { shop_id: 'afuri-ebisu' } })).ok(),
    ).toBe(true);
    for (const invalid of ['', 'ab', 'a'.repeat(31), 'with space', '@handle', '用户']) {
      const response = await page.request.post('/api/me/profile', {
        headers,
        multipart: { name: 'Original', username: invalid },
      });
      expect(response.status()).toBe(400);
      expect((await response.json()).error).toBe('INVALID_USERNAME');
    }
    await page.route('https://tile.openstreetmap.org/**', (r) =>
      r.fulfill({ contentType: 'image/png', body: png }),
    );
    await page.goto('/zh/me');
    await page.locator('.account-trigger').click();
    await page.getByRole('menuitem', { name: '修改个人资料', exact: true }).click();
    await page.getByLabel('用户名', { exact: true }).fill(otherName.toUpperCase());
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('这个用户名已被使用，请换一个。');
    expect((await (await page.request.get('/api/auth/get-session')).json()).user.username).toBe(
      old,
    );
    await page.getByLabel('用户名', { exact: true }).fill(next.toUpperCase());
    await page.getByLabel('昵称', { exact: true }).fill('Ramen friend');
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('个人资料已更新。');
    await expect(page.getByLabel('用户名', { exact: true })).toHaveValue(next);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.locator('.account-trigger')).toContainText('Ramen friend');
    await page.locator('.account-trigger').click();
    await expect(page.locator('.account-dropdown-label')).toContainText(`@${next}`);
    await page.keyboard.press('Escape');
    const session = await (await page.request.get('/api/auth/get-session')).json();
    expect(session.user).toMatchObject({
      id: original.id,
      email: original.email,
      username: next,
      name: 'Ramen friend',
    });
    const diary = await (await page.request.get('/api/me/checkins')).json();
    expect(diary.user.username).toBe(next);
    expect(diary.checkins).toHaveLength(1);
    expect(diary.checkins[0]).toMatchObject({
      user_id: original.id,
      shop_id: 'nakiryu',
      comment: 'Keep my journal',
    });
    expect(
      (await (await page.request.get('/api/me/wants')).json()).shops.map((shop: any) => shop.id),
    ).toEqual(['afuri-ebisu']);
    expect((await page.request.get(`/api/users/${next}/map`)).status()).toBe(200);
    expect((await page.request.get(`/api/users/${old}/map`)).status()).toBe(404);
    expect((await (await other.get('/api/auth/get-session')).json()).user.username).toBe(otherName);
    await page.goto(`/zh/u/${next}`);
    await expect(page.getByRole('heading', { name: `@${next}`, exact: true })).toBeVisible();
    const unchanged = await page.request.post('/api/me/profile', {
      headers,
      multipart: { name: 'Ramen friend' },
    });
    expect(unchanged.status()).toBe(200);
    expect((await (await page.request.get('/api/auth/get-session')).json()).user.username).toBe(
      next,
    );
  } finally {
    await other.dispose();
  }
});

test('profile shows verification action only in the unverified warning and removes Google linking', async ({
  page,
}) => {
  let verified = false;
  await page.route('**/api/config', (r) =>
    r.fulfill({ json: { google: true, emailVerification: true } }),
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
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    for (const lang of languages) {
      await page.goto(`/${lang}/`);
      await page.locator('.account-trigger').click();
      await page.getByRole('menuitem', { name: accountText(lang, 'profile'), exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByLabel(t(lang, 'username'), { exact: true })).toBeEditable();
      const warning = dialog.locator('.profile-email-warning');
      await expect(warning).toBeVisible();
      const action = warning.getByRole('link', {
        name: verificationText(lang, 'title'),
        exact: true,
      });
      await expect(action).toHaveAttribute('href', `/${lang}/verify-email`);
      const boxes = await warning.evaluate((el) => ({
        text: el.querySelector('span')!.getBoundingClientRect().right,
        action: el.querySelector('a')!.getBoundingClientRect().left,
      }));
      expect(boxes.action).toBeGreaterThanOrEqual(boxes.text);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(dialog.locator('a[href$="/link-google"]')).toHaveCount(0);
      await expect(dialog.locator('a[href$="/verify-email"]')).toHaveCount(1);
      if (lang === 'zh')
        await dialog.screenshot({ path: `output/account-review/username-warning-${width}.png` });
    }
  }
  verified = true;
  await page.goto('/zh/');
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: '修改个人资料', exact: true }).click();
  await expect(page.getByRole('dialog').locator('.profile-email-warning')).toHaveCount(0);
  await expect(
    page.getByRole('dialog').locator('a[href$="/verify-email"], a[href$="/link-google"]'),
  ).toHaveCount(0);
});
