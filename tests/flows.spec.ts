import { selectOption } from './helpers/select';
import { test, expect } from './helpers/test';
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
  await page.goto('/ja/register?next=/ja/me');
  await selectOption(page.locator('.language-picker [role=combobox]'), 'en');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Email', { exact: true }).fill(`${username}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/verify-email$/);
  await page.goto('/en/me');
  await expect(page.getByText('Your journal begins with your first bowl.')).toBeVisible();
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: 'Log out', exact: true }).click();
  await expect(
    page.getByRole('banner').getByRole('link', { name: 'Log in', exact: true }),
  ).toBeVisible();
  await page.goto('/ja/login?next=/ja/shops/afuri-ebisu%23checkin');
  await selectOption(page.locator('.language-picker [role=combobox]'), 'en');
  await page.getByLabel('Email', { exact: true }).fill(`${username}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/shops\/afuri-ebisu#checkin$/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goto('/en/shops/afuri-ebisu');
  await expect(page.getByRole('heading', { name: 'AFURI 恵比寿', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Eaten', exact: true }).click();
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
  await page.getByRole('link', { name: 'My ramen map', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/me$/);
  await expect(page.locator('.visited-shop')).toHaveCount(1);
  const mine = await (await page.request.get('/api/me/checkins')).json();
  expect(mine.visited).toBe(1);
  expect(mine.target).toBe(327);
  await expect(page.locator('.visited-map .map-pin')).toHaveCount(1);
  expect(mine.checkins).toHaveLength(1);
  expect(mine.checkins[0].rating).toBe(4);
  // A repeated visit increases check-ins, but never the distinct shop count.
  const repeat = await page.request.post('/api/checkins', {
    headers: { Origin: origin },
    data: { shop_id: 'afuri-ebisu', rating: 5, comment: 'Second visit', visited_at: '2026-01-01' },
  });
  expect(repeat.status()).toBe(201);
  expect((await (await page.request.get('/api/me/checkins')).json()).visited).toBe(1);
  // A later text-only visit must not hide the previous user photo.
  const detail = await (await page.request.get('/api/shops/afuri-ebisu')).json();
  expect(detail.shop.checkin_photo_url).toBe(created.photo_url);
  const listing = await (await page.request.get('/api/shops')).json();
  expect(listing.shops.find((s: { id: string }) => s.id === 'afuri-ebisu').checkin_photo_url).toBe(
    created.photo_url,
  );
  await expect(page.locator('.visited-shop .checkin-photos img')).toHaveAttribute(
    'src',
    created.photo_url,
  );
  await expect(page.locator('.journal-note')).toHaveText(
    'Bright yuzu broth. A bowl worth remembering.',
  );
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
  expect(map.target).toBe(327);
  await page.goto('/en/');
  const homeAtlas = page.locator('.home-atlas');
  await expect(homeAtlas.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  await expect(homeAtlas.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '327');
  await homeAtlas.getByRole('button', { name: 'Share my atlas', exact: true }).click();
  await expect(homeAtlas.getByRole('button', { name: 'Link copied', exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(copiedUrl);
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: 'Log out', exact: true }).click();
  await expect(homeAtlas.getByRole('link', { name: 'Log in to start recording' })).toBeVisible();
  await expect(homeAtlas.getByRole('progressbar')).toHaveCount(0);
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
  expect(shops.shops).toHaveLength(327);
  const filtered = await (
    await request.get('/api/shops?' + new URLSearchParams({ soup_type: 'shio', area: '渋谷区' }))
  ).json();
  expect(filtered.shops.map((s: { id: string }) => s.id)).toContain('afuri-ebisu');
  expect(filtered.shops.every((s: any) => s.soup_type === 'shio' && s.area === '渋谷区')).toBe(
    true,
  );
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

test('five locales, Bib Gourmand filters, mobile layout and registration entry', async ({
  page,
}) => {
  const cases = [
    ['ja', 'ホーム', 'ログインして記録を始める'],
    ['zh', '首页', '登录，开始记录'],
    ['zh-tw', '首頁', '登入，開始記錄'],
    ['ko', '홈', '로그인하고 기록하기'],
    ['en', 'Home', 'Log in to start recording'],
  ];
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [lang, nav, login] of cases) {
    await page.goto(`/${lang}/`);
    await expect(
      page.getByRole('navigation').getByRole('link', { name: nav, exact: true }),
    ).toBeVisible();
    await page.locator('.map-tiers button').nth(2).click();
    await expect(page.locator('.map-list-row')).toHaveCount(327);
    await expect(page.locator('.home-intro')).toHaveCount(0);
    await expect(page.locator('.home-atlas .home-atlas-actions a')).toHaveCount(1);
    await expect(page.locator('.home-atlas').getByRole('link', { name: login })).toHaveAttribute(
      'href',
      `/${lang}/login?next=/${lang}/me`,
    );
    await expect(page.locator('.map-pin.bib_gourmand')).toHaveCount(15);
    await expect(page.locator('.map-pin.bib_gourmand').first()).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(page.locator('.map-pin.none').first()).toHaveCSS(
      'background-color',
      'rgb(18, 56, 160)',
    );
    await expect(page.locator('.map-pin.star, .star-section')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await selectOption(page.getByLabel('Broth', { exact: true }), 'tonkotsu');
  await expect(page.locator('.map-list-row').filter({ hasText: '一蘭 渋谷店' })).toHaveCount(1);
  await expect(page.locator('.map-list-row').first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.locator('.map-list-row')).toHaveCount(327);
  await expect(page.getByRole('button', { name: 'Michelin stars', exact: true })).toHaveCount(0);
  await page.locator('.map-tiers button').nth(1).click();
  await expect(page.locator('.map-list-row')).toHaveCount(69);
  await selectOption(page.getByLabel('Broth', { exact: true }), 'tonkotsu');
  await expect(page.getByText('No shops match these filters.', { exact: true })).toBeVisible();
  await selectOption(page.getByLabel('Language', { exact: true }), 'zh-tw');
  await expect(page).toHaveURL('/zh-tw/');
});

test('production data matches the reviewed Tokyo 2026 list', () => {
  const shops = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
  const review = JSON.parse(
    readFileSync(new URL('../db/michelin-2026.json', import.meta.url), 'utf8'),
  );
  expect(shops).toHaveLength(327);
  expect(shops.filter((s: { michelin: string }) => s.michelin === 'star')).toHaveLength(0);
  const bib = shops.filter((s: { michelin: string }) => s.michelin === 'bib_gourmand');
  expect(bib).toHaveLength(15);
  expect(bib.map((s: { id: string }) => s.id).sort()).toEqual(
    review.bib_gourmand.map((s: { id: string }) => s.id).sort(),
  );
  expect(shops.find((s: { id: string }) => s.id === 'haruchan-ramen').michelin).toBe('none');
  expect(shops.find((s: { id: string }) => s.id === 'haruchan').name_ja).toBe(
    '銀座はるちゃんラーメン',
  );
  for (const shop of shops) {
    for (const language of ['ja', 'zh', 'zh_tw', 'ko', 'en']) {
      expect(shop[`name_${language}`].trim()).not.toBe('');
      expect(shop[`intro_${language}`].trim()).not.toBe('');
    }
  }
});

test('award collections: five locales, top navigation, history and current badges', async ({
  page,
}) => {
  const awards = JSON.parse(readFileSync(new URL('../db/awards.json', import.meta.url), 'utf8'));
  const production = JSON.parse(
    readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'),
  );
  const shops = production.map((shop: { id: string }) => ({
    ...shop,
    ...awards[shop.id],
    checkin_count: 0,
    average_rating: null,
  }));
  await page.route('**/api/shops', (route) => route.fulfill({ json: { shops, areas: [] } }));
  await page.route('**/api/shops/ginza-hachigou', (route) =>
    route.fulfill({
      json: {
        shop: shops.find((shop: { id: string }) => shop.id === 'ginza-hachigou'),
        checkins: [],
        nextOffset: null,
      },
    }),
  );
  const locales = [
    ['ja', 'ミシュラン一つ星（歴代）', 'ビブグルマン'],
    ['zh', '米其林一星（历史）', '米其林推荐（必比登）'],
    ['zh-tw', '米其林一星（歷史）', '米其林推薦（必比登）'],
    ['ko', '미쉐린 1스타 (역대)', '빕 구르망'],
    ['en', 'Michelin one star', 'Bib Gourmand'],
  ];
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [lang, michelin, bib] of locales) {
      await page.goto(`/${lang}/`);
      const navigation = page.getByRole('navigation');
      for (const path of ['michelin', 'bib']) {
        const tab = navigation.locator(`a[href="/${lang}/${path}"]`);
        await tab.scrollIntoViewIfNeeded();
        // Horizontal scrolling rounds to whole pixels; allow subpixel clipping.
        await expect(tab).toBeInViewport({ ratio: 0.99 });
        const box = await tab.boundingBox();
        expect(box!.y + box!.height).toBeLessThan(230);
      }
      await navigation.locator(`a[href="/${lang}/michelin"]`).click();
      await expect(page).toHaveURL(`/${lang}/michelin`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(michelin);
      await expect(page.locator('.award-page .shop-card')).toHaveCount(4);
      await expect(page.locator('.award-page .badge.bib_gourmand')).toHaveCount(2);
      await expect(page.locator('.award-page-intro')).toContainText('2024');
      await navigation.locator(`a[href="/${lang}/bib"]`).click();
      await expect(page).toHaveURL(`/${lang}/bib`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(bib);
      await expect(page.locator('.award-page .shop-card')).toHaveCount(69);
      await expect(page.locator('.award-page .badge.bib_gourmand')).toHaveCount(15);
      await expect(page.locator('.award-page-intro')).toContainText('2015');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.locator(`.award-page a[href="/${lang}/shops/ginza-hachigou"]`).click();
      await expect(page.locator('.shop-awards p')).toHaveText(
        awards['ginza-hachigou'][`awards_${lang.replace('-', '_')}`],
      );
      await expect(page.locator('.shop-awards > svg')).toBeVisible();
    }
  }
});
