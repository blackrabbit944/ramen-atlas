import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const origin = 'http://127.0.0.1:8787';
const password = 'Atlas-Test-Only-2026!';
const unique = () => `r${Date.now()}${Math.floor(Math.random() * 1000)}`;
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
// Keep CI independent of external tile/font availability; the actual OSM map is also visually checked locally.
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ contentType: 'text/css', body: '' }),
  );
});

test('registration → explicit email login → R2 photo check-in → atlas → anonymous share + OG', async ({
  page,
  browser,
}) => {
  const username = unique();
  await page.goto('/en/register');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Email', { exact: true }).fill(`${username}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/me$/);
  await expect(
    page.getByText('A blank map, a city of possibilities. Find your first bowl.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Log in', exact: true })).toBeVisible();
  await page.goto('/en/login');
  await page.getByLabel('Email', { exact: true }).fill(`${username}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/me$/);
  await page.goto('/en/shops/afuri-ebisu');
  await expect(page.getByRole('heading', { name: 'AFURI 恵比寿', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '4 / 5', exact: true }).check();
  await page
    .getByLabel('Your notes', { exact: true })
    .fill('Bright yuzu broth. A bowl worth remembering.');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'bowl.png', mimeType: 'image/png', buffer: png });
  const save = page.waitForResponse(
    (r) => r.url().endsWith('/api/checkins') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save check-in', exact: true }).click();
  const saved = await save;
  expect(saved.status()).toBe(201);
  const created = await saved.json();
  expect(created.photo_url).toMatch(/^\/photos\/[a-f0-9-]+\.webp$/);
  const photo = await page.request.get(created.photo_url);
  expect(photo.status()).toBe(200);
  expect(photo.headers()['content-type']).toBe('image/webp');
  expect((await photo.body()).length).toBeGreaterThan(0);
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: username })
      .getByText('Bright yuzu broth. A bowl worth remembering.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'My atlas', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/me$/);
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  const mine = await (await page.request.get('/api/me/checkins')).json();
  expect(mine.visited).toBe(1);
  expect(mine.checkins).toHaveLength(1);
  expect(mine.checkins[0].rating).toBe(4);
  // A repeated visit increases check-ins, but never the distinct shops / 300 count.
  const repeat = await page.request.post('/api/checkins', {
    headers: { Origin: origin },
    data: { shop_id: 'afuri-ebisu', rating: 5, comment: 'Second visit', visited_at: '2026-01-01' },
  });
  expect(repeat.status()).toBe(201);
  expect((await (await page.request.get('/api/me/checkins')).json()).visited).toBe(1);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Share my atlas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Link copied', exact: true })).toBeVisible();
  const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiedUrl).toBe(`${origin}/en/u/${username}`);
  const anon = await browser.newContext();
  await anon.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  const publicPage = await anon.newPage();
  await publicPage.goto(copiedUrl);
  await expect(
    publicPage.getByRole('heading', { name: `@${username}`, exact: true }),
  ).toBeVisible();
  await expect(publicPage.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  await expect(publicPage.getByRole('button', { name: 'Save check-in' })).toHaveCount(0);
  await expect(publicPage.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    `${username}’s ramen map · Ramen Atlas`,
  );
  await expect(publicPage.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    `${origin}/og-card.png`,
  );
  expect((await publicPage.request.get('/og-card.png')).headers()['content-type']).toBe(
    'image/png',
  );
  const og = await publicPage.request.get(`/u/${username}`);
  expect(await og.text()).toContain('property="og:description"');
  const map = await (await publicPage.request.get(`/api/users/${username}/map`)).json();
  expect(map.user).toEqual({ username });
  expect(JSON.stringify(map)).not.toContain('@example.com');
  expect(map).not.toHaveProperty('checkins');
  await anon.close();
});

test('API authentication, validation, ownership, filters and unknown routes', async ({
  request,
}) => {
  expect((await request.get('/api/me/checkins')).status()).toBe(401);
  expect(
    (await request.post('/api/checkins', { headers: { Origin: origin }, data: {} })).status(),
  ).toBe(401);
  expect(
    (
      await request.post('/api/checkins', { headers: { Origin: 'https://evil.example' }, data: {} })
    ).status(),
  ).toBe(403);
  const shops = await (await request.get('/api/shops')).json();
  expect(shops.shops).toHaveLength(20);
  const filtered = await (await request.get('/api/shops?soup_type=shio&area=Shibuya')).json();
  expect(filtered.shops.map((s: { id: string }) => s.id)).toEqual(['afuri-ebisu']);
  const bib = await (await request.get('/api/shops?michelin=bib_gourmand')).json();
  expect(bib.shops.length).toBeGreaterThan(0);
  expect(bib.shops.every((s: { michelin: string }) => s.michelin === 'bib_gourmand')).toBe(true);
  expect((await request.get('/api/shops?soup_type=invalid')).status()).toBe(400);
  expect((await request.get('/api/shops/missing')).status()).toBe(404);
  expect((await request.get('/api/not-an-endpoint')).status()).toBe(404);
  expect((await request.get('/api/users/missing_user/map')).status()).toBe(404);
  const username = unique();
  const signup = await request.post('/api/auth/sign-up/email', {
    headers: { Origin: origin },
    data: { name: username, username, email: `${username}@example.com`, password },
  });
  expect(signup.status()).toBe(200);
  const base = { shop_id: 'afuri-ebisu', rating: 5, comment: '', visited_at: '2026-01-01' };
  for (const invalid of [
    { rating: 6 },
    { rating: 2.5 },
    { visited_at: '2026-02-30' },
    { visited_at: '2999-01-01' },
    { comment: 'x'.repeat(1001) },
    { photo_url: 'https://example.com/external.jpg' },
  ])
    expect(
      (
        await request.post('/api/checkins', {
          headers: { Origin: origin },
          data: { ...base, ...invalid },
        })
      ).status(),
    ).toBe(400);
  expect(
    (
      await request.post('/api/checkins', {
        headers: { Origin: origin },
        data: { ...base, shop_id: 'missing' },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.post('/api/checkins', {
        headers: { Origin: origin },
        multipart: {
          ...base,
          rating: '5',
          photo: {
            name: 'fake.png',
            mimeType: 'image/png',
            buffer: Buffer.from('<script>alert(1)</script>'),
          },
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post('/api/checkins', {
        headers: { Origin: origin },
        multipart: {
          ...base,
          rating: '5',
          photo: {
            name: 'large.png',
            mimeType: 'image/png',
            buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
          },
        },
      })
    ).status(),
  ).toBe(413);
  const own = await (await request.get('/api/me/checkins')).json();
  expect(own.checkins).toHaveLength(0);
  expect(own.visited).toBe(0);
});

test('five locales, filters, mobile layout and empty award section', async ({ page }) => {
  const cases = [
    ['ja', '地図を探す'],
    ['zh', '探索地图'],
    ['zh-tw', '探索地圖'],
    ['ko', '지도 탐색'],
    ['en', 'Explore'],
  ];
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [lang, nav] of cases) {
    await page.goto(`/${lang}/`);
    await expect(
      page.getByRole('navigation').getByRole('link', { name: nav, exact: true }),
    ).toBeVisible();
    await expect(page.locator('.map-list-row')).toHaveCount(20);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await page.getByLabel('Broth', { exact: true }).selectOption('tonkotsu');
  await expect(page.locator('.map-list-row')).toHaveCount(1);
  await expect(page.locator('.map-list-row')).toContainText('一蘭 渋谷店');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.locator('.map-list-row')).toHaveCount(20);
  await page.getByRole('button', { name: 'Michelin stars', exact: true }).click();
  await expect(page.getByText('No shops match these filters.', { exact: true })).toBeVisible();
  await expect(
    page.getByText('No currently starred shops in this sample.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Language', { exact: true }).selectOption('zh-tw');
  await expect(page).toHaveURL('/zh-tw/');
});
