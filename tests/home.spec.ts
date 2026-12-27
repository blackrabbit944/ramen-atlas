import { selectOption } from './helpers/select';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const awards = JSON.parse(readFileSync(new URL('../db/awards.json', import.meta.url), 'utf8'));
const production = JSON.parse(
  readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'),
);
const fixture = production.map((shop: { id: string }) => ({
  ...shop,
  ...awards[shop.id],
  rating_count: 0,
}));
const locales = ['ja', 'zh', 'zh-tw', 'ko', 'en'];
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
});

test('map first: three synchronized collections in five languages on desktop and mobile', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const shops = process.env.ATLAS_TEST_URL
    ? (await (await request.get('/api/shops')).json()).shops
    : fixture;
  if (!process.env.ATLAS_TEST_URL)
    await page.route('**/api/shops', (r) =>
      r.fulfill({ json: { shops, areas: [...new Set(shops.map((s: any) => s.area))] } }),
    );
  const history = shops.filter((s: any) => s.tier === 'star');
  expect(history).toHaveLength(4);
  const ids = (rows: any[]) => rows.map((s) => s.name_ja).sort();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of locales) {
      await page.goto(`/${lang}/`);
      const tabs = page.locator('.map-tiers button');
      await expect(tabs).toHaveCount(3);
      await expect(tabs.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.refinement-panel')).toHaveCount(0);
      await expect(page.locator('#explore .map-pin')).toHaveCount(4);
      await expect(page.locator('.home-map-legend li')).toHaveCount(2);
      for (const kind of ['bib_gourmand', 'none']) {
        const legend = page.locator(`.home-map-legend .map-marker-symbol.${kind}`);
        const pin = page.locator(`#explore .map-pin.${kind}`).first();
        expect(await legend.innerHTML()).toBe(await pin.innerHTML());
      }
      const legend = await page.locator('.home-map-legend').boundingBox();
      const map = await page.locator('#explore .map').boundingBox();
      expect(legend!.y).toBeGreaterThanOrEqual(map!.y + map!.height);
      expect(map!.y).toBeLessThan(510);
      expect(Math.min(844, map!.y + map!.height) - map!.y).toBeGreaterThan(280);
      for (const [i, cohort] of [
        [0, history],
        [1, shops.filter((s: any) => s.michelin_years.bib_gourmand.length)],
        [2, shops],
      ] as const) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.map-list-row')).toHaveCount(cohort.length);
        await expect(page.locator('#explore .map-pin')).toHaveCount(cohort.length);
        expect(await page.locator('.map-list-row h3').allTextContents()).toEqual(
          cohort.map((s: any) => s.name_ja),
        );
        expect(
          await page
            .locator('#explore .map-pin')
            .evaluateAll((pins) => pins.map((p) => p.getAttribute('title')).sort()),
        ).toEqual(ids(cohort));
        await expect(tabs.nth(i).locator('svg')).toHaveCount(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await tabs.nth(2).click();
      await selectOption(page.locator('.filters [role=combobox]').nth(0), 'shoyu');
      const filtered = shops.filter((s: any) => s.soup_type === 'shoyu');
      await expect(page.locator('.map-list-row')).toHaveCount(filtered.length);
      await expect(page.locator('#explore .map-pin')).toHaveCount(filtered.length);
      await selectOption(page.locator('.filters [role=combobox]').nth(1), shops[0].area);
      const combined = filtered.filter((s: any) => s.area === shops[0].area);
      await expect(page.locator('.map-list-row')).toHaveCount(combined.length);
      await expect(page.locator('#explore .map-pin')).toHaveCount(combined.length);
      await tabs.nth(0).click();
      await expect(page.locator('.refinement-panel')).toHaveCount(0);
      await expect(page.locator('.map-list-row')).toHaveCount(4);
      await expect(page.locator('#explore .map-pin')).toHaveCount(4);
      await tabs.nth(2).click();
      await expect(page.locator('.map-list-row')).toHaveCount(combined.length);
      await page.locator('.filters .text-button').click();
      await expect(page.locator('.map-list-row')).toHaveCount(327);
      await tabs.nth(0).click();
      await expect(page.locator('.map-list-row')).toHaveCount(4);
      await page.screenshot({
        animations: 'disabled',
        path: `test-results/home-${lang}-${width}.png`,
      });
    }
  }
});

test('slow first load shows skeleton counts and keeps map space', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/shops', async (r) => {
    await gate;
    await r.fulfill({ json: { shops: fixture, areas: [] } });
  });
  await page.goto('/ja/');
  await expect(page.locator('.map-tiers .count-skeleton')).toHaveCount(3);
  await expect(page.locator('.map-layout')).toBeVisible();
  release();
  await expect(page.locator('.map-list-row')).toHaveCount(4);
});

test('district filter contains Tokyo’s 23 wards and keeps outside shops in the all collection', async ({
  page,
}) => {
  await page.route('**/api/shops', (r) => r.fulfill({ json: { shops: fixture, areas: [] } }));
  await page.goto('/zh/');
  await expect(page.locator('.header-nav a')).toHaveText([
    '首页',
    '米其林一星',
    '米其林推荐',
    '我的拉面地图',
  ]);
  await expect(page.locator('.filter-panel')).toHaveCount(1);
  await page.locator('.map-tiers button').nth(2).click();
  await expect(page.locator('.filter-panel')).toHaveCount(2);
  const district = page.getByRole('combobox', { name: '东京 23 区' });
  await district.click();
  await expect(page.getByRole('option')).toHaveCount(24);
  await expect(page.getByRole('option').nth(1)).toHaveText('千代田区');
  await expect(page.getByRole('option').last()).toHaveText('江户川区');
  await expect(page.getByRole('option', { name: '东京 23 区外' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await selectOption(district, '渋谷区');
  await expect(page.locator('.map-list-row')).toHaveCount(
    fixture.filter((s: any) => s.area === '渋谷区').length,
  );
  await expect(page.locator('.map-list-row .row-meta')).toContainText(
    Array(fixture.filter((s: any) => s.area === '渋谷区').length).fill('涩谷区'),
  );
  await page.locator('.filters .text-button').click();
  await expect(page.locator('.map-list-row')).toHaveCount(327);
  await expect(
    page.locator('.map-list-row .row-meta').filter({ hasText: '东京 23 区外' }),
  ).toHaveCount(26);
  await expect(page.locator('.home-atlas-actions a')).toHaveCount(1);
  await expect(page.locator('.home-atlas-actions a')).toHaveAttribute(
    'href',
    '/zh/login?next=/zh/me',
  );
});

test('shadcn selects support keyboard selection, cancellation and focus restoration', async ({
  page,
}) => {
  await page.route('**/api/shops', (route) =>
    route.fulfill({ json: { shops: fixture, areas: [] } }),
  );
  await page.goto('/en/');
  await page.locator('.map-tiers button').nth(1).click();
  const year = page.getByRole('combobox', { name: 'Guide edition' });
  await year.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('option', { name: '2026', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(year).toHaveText('2026');
  await expect(year).toBeFocused();
  await expect(page.locator('.map-list-row')).toHaveCount(16);

  await page.keyboard.press('Enter');
  await page.keyboard.press('Home');
  await expect(page.getByRole('option').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(year).toHaveText('2026');
  await expect(year).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 844 });
  await year.click();
  const menu = await page.getByRole('listbox').boundingBox();
  expect(menu!.x).toBeGreaterThanOrEqual(0);
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(320);
  await page.screenshot({ path: 'test-results/select-mobile.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(year).toBeFocused();
});

test('login and registration language switches preserve localized destination and rating intent', async ({
  page,
}) => {
  for (const route of ['login', 'register']) {
    for (const destination of ['/ja/me', '/ja/shops/nakiryu#checkin', '/ja/shops/nakiryu']) {
      await page.goto(`/ja/${route}?next=${encodeURIComponent(destination)}`);
      for (const lang of locales) {
        await selectOption(page.locator('.language-picker [role=combobox]'), lang);
        const url = new URL(page.url());
        expect(url.pathname).toBe(`/${lang}/${route}`);
        expect(url.searchParams.get('next')).toBe(destination.replace('/ja/', `/${lang}/`));
        const alternate = await page.locator('.auth-toggle a').getAttribute('href');
        expect(new URL(alternate!, page.url()).searchParams.get('next')).toBe(
          destination.replace('/ja/', `/${lang}/`),
        );
      }
    }
  }
  await page.goto('/ja/login?next=https://example.com');
  await selectOption(page.locator('.language-picker [role=combobox]'), 'en');
  expect(new URL(page.url()).searchParams.get('next')).toBe('/en/me');
});
