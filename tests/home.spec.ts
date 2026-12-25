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
  const shops = process.env.ATLAS_TEST_URL
    ? (await (await request.get('/api/shops')).json()).shops
    : fixture;
  if (!process.env.ATLAS_TEST_URL)
    await page.route('**/api/shops', (r) =>
      r.fulfill({ json: { shops, areas: [...new Set(shops.map((s: any) => s.area))] } }),
    );
  const history = shops.filter(
    (s: any) =>
      /ミシュラン|米其林|michelin|미쉐린/i.test([s.awards_ja, s.awards_en].join(' ')) &&
      /星|\bstars?\b|bib\s+gourmand/i.test([s.awards_ja, s.awards_en].join(' ')),
  );
  expect(history).toHaveLength(48);
  const ids = (rows: any[]) => rows.map((s) => s.name_ja).sort();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of locales) {
      await page.goto(`/${lang}/`);
      const tabs = page.locator('.map-tiers button');
      await expect(tabs).toHaveCount(3);
      await expect(tabs.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#explore .map-pin')).toHaveCount(48);
      const map = await page.locator('#explore .map').boundingBox();
      expect(map!.y).toBeLessThan(380);
      expect(Math.min(844, map!.y + map!.height) - map!.y).toBeGreaterThan(280);
      for (const [i, cohort] of [
        [0, history],
        [1, shops.filter((s: any) => s.michelin === 'bib_gourmand')],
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
      await tabs.nth(0).click();
      await page.locator('.filters select').nth(0).selectOption('shoyu');
      const filtered = history.filter((s: any) => s.soup_type === 'shoyu');
      await expect(page.locator('.map-list-row')).toHaveCount(filtered.length);
      await expect(page.locator('#explore .map-pin')).toHaveCount(filtered.length);
      await page.locator('.filters select').nth(1).selectOption(shops[0].area);
      const combined = filtered.filter((s: any) => s.area === shops[0].area);
      await expect(page.locator('.map-list-row')).toHaveCount(combined.length);
      await expect(page.locator('#explore .map-pin')).toHaveCount(combined.length);
      await page.locator('.filters .text-button').click();
      await expect(page.locator('.map-list-row')).toHaveCount(48);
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
  await expect(page.locator('.result-count .count-skeleton')).toBeVisible();
  await expect(page.locator('.map-tiers .count-skeleton')).toHaveCount(3);
  await expect(page.locator('.result-count')).not.toContainText('0');
  await expect(page.locator('.result-count')).not.toContainText('—');
  await expect(page.locator('.map-layout')).toBeVisible();
  release();
  await expect(page.locator('.map-list-row')).toHaveCount(48);
});

test('login and registration language switches preserve localized destination and rating intent', async ({
  page,
}) => {
  for (const route of ['login', 'register']) {
    for (const destination of ['/ja/me', '/ja/shops/nakiryu#checkin', '/ja/shops/nakiryu']) {
      await page.goto(`/ja/${route}?next=${encodeURIComponent(destination)}`);
      for (const lang of locales) {
        await page.locator('.language-picker select').selectOption(lang);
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
  await page.locator('.language-picker select').selectOption('en');
  expect(new URL(page.url()).searchParams.get('next')).toBe('/en/me');
});
