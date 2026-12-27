import { type APIRequestContext, type APIResponse } from '@playwright/test';
import { test, expect } from './helpers/test';
import { appendFileSync, readFileSync } from 'node:fs';
const origin = process.env.ATLAS_TEST_URL || 'http://127.0.0.1:8787';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const password = 'Atlas-Wants-Test-2026!';
const track = (data: object) => {
  if (process.env.ATLAS_CLEANUP_FILE)
    appendFileSync(process.env.ATLAS_CLEANUP_FILE, JSON.stringify(data) + '\n');
};
const username = () => {
  const value = `wants_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  track({ username: value });
  return value;
};

// Respect Better Auth's signup throttle when the whole suite shares one IP.
const backoff = (response: APIResponse) =>
  new Promise((resolve) =>
    setTimeout(resolve, (Number(response.headers()['retry-after']) || 10) * 1000 + 100),
  );
async function signup(request: APIRequestContext, name: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await request.post('/api/auth/sign-up/email', {
      headers: { Origin: origin },
      data: { name, username: name, email: `${name}@example.com`, password },
    });
    if (response.status() !== 429) return response;
    await backoff(response);
  }
  throw new Error('Signup remained rate limited');
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
});

test('wants API: auth, origin, idempotency, isolation, latest rating and atomic conversion', async ({
  request,
  playwright,
}) => {
  for (const method of ['post', 'delete'] as const) {
    expect(
      (
        await request[method]('/api/wants', {
          headers: { Origin: origin },
          data: { shop_id: 'afuri-ebisu' },
        })
      ).status(),
    ).toBe(401);
  }
  expect((await request.get('/api/me/wants')).status()).toBe(401);
  const name = username();
  expect((await signup(request, name)).status()).toBe(200);
  const headers = { Origin: origin };
  for (const method of ['post', 'delete'] as const) {
    expect(
      (
        await request[method]('/api/wants', {
          headers: { Origin: 'https://evil.example' },
          data: { shop_id: 'afuri-ebisu' },
        })
      ).status(),
    ).toBe(403);
    expect((await request[method]('/api/wants', { headers, data: {} })).status()).toBe(400);
    expect(
      (await request[method]('/api/wants', { headers, data: { shop_id: 'missing' } })).status(),
    ).toBe(404);
  }
  for (let i = 0; i < 2; i++)
    expect(
      (
        await request.post('/api/wants', {
          headers,
          data: { shop_id: 'afuri-ebisu', user_id: 'ignored' },
        })
      ).ok(),
    ).toBe(true);
  expect((await (await request.get('/api/me/wants')).json()).shops).toHaveLength(1);
  let detail = (await (await request.get('/api/shops/afuri-ebisu')).json()).shop;
  expect(detail.want).toBe(1);
  expect(detail.eaten).toBe(0);
  const before = detail.rating_count;
  const baseline = await (await request.get('/api/shops/afuri-ebisu')).json();
  const other = await playwright.request.newContext({ baseURL: origin });
  try {
    const name2 = username();
    expect((await signup(other, name2)).status()).toBe(200);
    expect((await (await other.get('/api/me/wants')).json()).shops).toHaveLength(0);
    expect(
      (await other.delete('/api/wants', { headers, data: { shop_id: 'afuri-ebisu' } })).ok(),
    ).toBe(true);
    expect((await (await request.get('/api/me/wants')).json()).shops).toHaveLength(1);
    expect((await (await other.get('/api/shops/afuri-ebisu')).json()).shop.want).toBe(0);
  } finally {
    await other.dispose();
  }
  for (const rating of [1, 5]) {
    expect(
      (
        await request.post('/api/checkins', {
          headers,
          data: {
            shop_id: 'afuri-ebisu',
            rating,
            comment: 'Wants integration check',
            visited_at: '2026-01-01',
          },
        })
      ).status(),
    ).toBe(201);
    const summary = await (await request.get('/api/shops/afuri-ebisu')).json();
    detail = summary.shop;
    expect(summary.count).toBe(before + 1);
    expect(summary.avg).toBe(detail.average_rating);
    expect(
      Object.values(summary.rating_distribution).reduce((a: number, b) => a + Number(b), 0),
    ).toBe(summary.count);
    for (const stars of [1, 2, 3, 4, 5])
      expect(summary.rating_distribution[stars]).toBe(
        baseline.rating_distribution[stars] + (stars === rating ? 1 : 0),
      );
    expect(summary.checkins.filter((c: { username: string }) => c.username === name)).toHaveLength(
      1,
    );
    expect(summary.my_review.rating).toBe(rating);
    expect(detail.want).toBe(0);
    expect(detail.eaten).toBe(1);
    expect(detail.my_rating).toBe(rating);
    expect(detail.rating_count).toBe(before + 1);
  }
  expect((await (await request.get('/api/me/wants')).json()).shops).toHaveLength(0);
  const listed = (await (await request.get('/api/shops')).json()).shops.find(
    (s: { id: string }) => s.id === 'afuri-ebisu',
  );
  expect(listed.my_rating).toBe(5);
  expect(listed.rating_count).toBe(detail.rating_count);
  const own = (await (await request.get('/api/me/checkins')).json()).shops[0];
  expect(own.average_rating).toBe(detail.average_rating);
  expect(own.my_rating).toBe(5);
});

test('five-language buttons, anonymous login, mobile stars and want → photo check-in → eaten', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [lang, want, eaten] of [
    ['ja', '食べたい', '食べた'],
    ['zh', '想吃', '吃过'],
    ['zh-tw', '想吃', '吃過'],
    ['ko', '먹고 싶어요', '먹었어요'],
    ['en', 'Want to eat', 'Eaten'],
  ]) {
    await page.goto(`/${lang}/shops/afuri-ebisu`);
    await expect(page.getByRole('button', { name: want, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.locator('.distribution-row')).toHaveCount(5);
    await page.getByRole('button', { name: eaten, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/login\\?next=`));
  }
  await page.goto('/en/');
  await page.locator('.map-tiers button').nth(2).click();
  const card = page.locator('.map-list-item').first();
  await card.getByRole('button', { name: 'Want to eat', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  await page.goto('/en/register?next=%2Fen%2Fshops%2Fafuri-ebisu%23checkin');
  const name = username();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(`${name}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  for (let attempt = 0; attempt < 3; attempt++) {
    const pending = page.waitForResponse((r) => r.url().endsWith('/api/auth/sign-up/email'));
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    const response = await pending;
    if (response.status() !== 429) {
      expect(response.status()).toBe(200);
      break;
    }
    await new Promise((resolve) =>
      setTimeout(resolve, (Number(response.headers()['retry-after']) || 10) * 1000 + 100),
    );
  }
  await expect(page).toHaveURL('/en/verify-email');
  await page.goto('/en/shops/afuri-ebisu#checkin');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const want = page.getByRole('button', { name: 'Want to eat', exact: true });
  await want.click();
  await expect(want).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/en/me');
  await page.getByRole('tab', { name: /Want to visit/ }).click();
  const list = page.locator('.want-list');
  await expect(list.locator('.want-item')).toHaveCount(1);
  await list.getByRole('button', { name: 'Remove from list' }).click();
  await expect(list.locator('.want-item')).toHaveCount(0);
  await page.goto('/en/shops/afuri-ebisu');
  await want.click();
  await expect(want).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(want).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/en/me');
  await page.getByRole('tab', { name: /Want to visit/ }).click();
  await list.getByRole('button', { name: 'Eaten', exact: true }).click();
  await expect(page).toHaveURL('/en/shops/afuri-ebisu#checkin');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save check-in', exact: true })).toBeDisabled();
  await page.getByRole('radio', { name: '1 / 5', exact: true }).focus();
  await page.keyboard.down('ArrowRight');
  await expect(page.getByRole('radio', { name: '2 / 5', exact: true })).toBeChecked();
  await page.keyboard.up('ArrowRight');
  await page.getByRole('radio', { name: '4 / 5', exact: true }).check();
  await page.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Save check-in', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page
    .getByLabel('Your notes', { exact: true })
    .fill('Wants flow verification — rich broth.');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'bowl.png', mimeType: 'image/png', buffer: png });
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/checkins') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save check-in', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const { photo_url } = await response.json();
  track({ photo_url });
  expect((await page.request.get(photo_url)).status()).toBe(200);
  await expect(page.getByRole('button', { name: /Eaten.*My rating: 4/ })).toBeVisible();
  await expect(want).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const beforeEdit = await (await page.request.get('/api/shops/afuri-ebisu')).json();
  await page.getByRole('button', { name: /Eaten.*My rating: 4/ }).click();
  await expect(page.getByRole('radio', { name: '4 / 5', exact: true })).toBeChecked();
  await expect(page.getByLabel('Your notes', { exact: true })).toHaveValue(
    'Wants flow verification — rich broth.',
  );
  await expect(page.locator('.photo-preview')).toHaveAttribute('src', photo_url);
  await page.getByRole('radio', { name: '2 / 5', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.eaten-action')).toBeFocused();
  await page.getByRole('button', { name: /Eaten.*My rating: 4/ }).click();
  await expect(page.getByRole('radio', { name: '4 / 5', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: '5 / 5', exact: true }).check();
  await page.getByRole('button', { name: 'Save check-in', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Eaten.*My rating: 5/ })).toBeVisible();
  const afterEdit = await (await page.request.get('/api/shops/afuri-ebisu')).json();
  expect(afterEdit.count).toBe(beforeEdit.count);
  expect(afterEdit.rating_distribution[4]).toBe(beforeEdit.rating_distribution[4] - 1);
  expect(afterEdit.rating_distribution[5]).toBe(beforeEdit.rating_distribution[5] + 1);
  expect(afterEdit.my_review.photo_url).toBe(photo_url);
  expect(afterEdit.checkins.filter((c: { username: string }) => c.username === name)).toHaveLength(
    1,
  );
  await expect(page.locator('.checkin-entry').filter({ hasText: name })).toHaveCount(1);
  for (const [locale, eaten] of [
    ['ja', '食べた'],
    ['zh', '已吃过'],
    ['zh-tw', '已吃過'],
    ['ko', '먹었어요'],
    ['en', 'Eaten'],
  ]) {
    await page.goto(`/${locale}/shops/afuri-ebisu`);
    await expect(page.getByRole('radio')).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`^${eaten} `) }).click();
    await expect(page.getByRole('radio', { name: '5 / 5', exact: true })).toBeChecked();
    expect(
      await page.evaluate(
        () =>
          document.querySelector('[role=dialog]')!.scrollWidth <=
          document.querySelector('[role=dialog]')!.clientWidth,
      ),
    ).toBe(true);
    await page.keyboard.press('Escape');
  }
  await page.goto('/en/me');
  await page.getByRole('tab', { name: /Want to visit/ }).click();
  await expect(list.locator('.want-item')).toHaveCount(0);
  await page.getByRole('tab', { name: /^Visited/ }).click();
  await expect(page.locator('.visited-map')).toBeVisible();
  await expect(page.locator('.journal-rating')).toContainText('5 / 5');
  await expect(page.locator('.journal-note')).toHaveText('Wants flow verification — rich broth.');
  await expect(page.locator('.visited-shop .checkin-photos img')).toHaveAttribute('src', photo_url);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: 'Log out', exact: true }).click();
  await expect(
    page.getByRole('banner').getByRole('link', { name: 'Log in', exact: true }),
  ).toBeVisible();
  await page.goto('/en/shops/afuri-ebisu');
  await expect(page.getByRole('button', { name: 'Eaten', exact: true })).toBeVisible();
  await expect(page.locator('.my-rating')).toHaveCount(0);
});

test('unrated shops show an empty distribution and no rating editor', async ({ page }) => {
  const listing = await (await page.request.get('/api/shops')).json();
  const shop = listing.shops.find((s: { rating_count: number }) => s.rating_count === 0);
  expect(shop).toBeTruthy();
  const detail = await (await page.request.get(`/api/shops/${shop.id}`)).json();
  expect(detail.avg).toBeNull();
  expect(detail.count).toBe(0);
  expect(detail.rating_distribution).toEqual({ 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 });
  expect(detail.my_review).toBeNull();
  expect(detail.checkins).toEqual([]);
  await page.goto(`/zh/shops/${shop.id}`);
  await expect(page.locator('.rating-score')).toContainText('暂无评分');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.distribution-row')).toHaveCount(5);
  await page.goto('/zh/');
  const card = page.locator(`.shop-card[data-shop-id="${shop.id}"]`).first();
  if (await card.count()) await expect(card.locator('.rating')).toHaveText('暂无评分');
});
