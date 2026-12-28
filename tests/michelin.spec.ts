import { selectOption } from './helpers/select';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const seed = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
// Independently reviewed edition totals, including recipients that later closed or moved.
const counts = [22, 27, 27, 24, 21, 20, 18, 18, 18, 19, 17, 16];
const stars = [
  'ginza-hachigou',
  'japanese-soba-noodles-tsuta',
  'nakiryu',
  'soba-house-konjiki-hototogisu',
];

test('persisted history: exact four stars, 69 Bib recipients, 327 shops and complete new records', async ({
  request,
}) => {
  const response = await request.get('/api/shops');
  expect(response.ok()).toBe(true);
  const { shops } = await response.json();
  expect(shops).toHaveLength(327);
  expect(
    shops
      .filter((s: any) => s.tier === 'star')
      .map((s: any) => s.id)
      .sort(),
  ).toEqual(stars);
  expect(shops.filter((s: any) => s.michelin_years.bib_gourmand.length)).toHaveLength(69);
  for (let i = 0; i < counts.length; i++)
    expect(shops.filter((s: any) => s.michelin_years.bib_gourmand.includes(2015 + i))).toHaveLength(
      counts[i],
    );
  for (const expected of seed) {
    const actual = shops.find((s: any) => s.id === expected.id);
    expect(actual.michelin_years).toEqual(expected.michelin_years);
    expect(actual.tier).toBe(expected.tier);
    expect(actual.history_status).toBe(expected.history_status);
    for (const lang of ['ja', 'zh', 'zh_tw', 'ko', 'en']) {
      expect(actual[`name_${lang}`]).toBeTruthy();
      expect(actual[`intro_${lang}`]).toBeTruthy();
    }
    expect(actual.lat).toBeGreaterThan(35.4);
    expect(actual.lng).toBeGreaterThan(138.9);
    expect(actual.area).toBeTruthy();
    expect(actual.soup_type).toBeTruthy();
  }
  const detail = await (await request.get('/api/shops/tsutanoha')).json();
  expect(detail.shop.michelin_years).toEqual({ star: [], bib_gourmand: [2016] });
  const goryokaku = shops.find((s: any) => s.id === 'hakodate-shio-ramen-goryokaku');
  expect(goryokaku.michelin_years.bib_gourmand).toEqual([2025, 2026]);
  expect(goryokaku.michelin).toBe('none');
  expect(goryokaku.history_status).toBe('relocated');
});

for (const width of [320, 390, 1440]) {
  test(`all twelve Bib editions synchronize pins and list in five languages at ${width}px; year is scoped to Bib`, async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const { shops } = await (await request.get('/api/shops')).json();
    await page.route('https://tile.openstreetmap.org/**', (r) =>
      r.fulfill({ contentType: 'image/png', body: png }),
    );
    await page.route('https://fonts.googleapis.com/**', (r) =>
      r.fulfill({ contentType: 'text/css', body: '' }),
    );
    await page.setViewportSize({ width, height: 844 });
    for (const lang of ['ja', 'zh', 'zh-tw', 'ko', 'en']) {
      await page.goto(`/${lang}/`);
      const tabs = page.locator('.map-tiers button');
      const year = page.locator('.bib-year-filter [role=combobox]');
      await expect(page.locator('.map-list-row')).toHaveCount(4);
      await expect(year).toHaveCount(0);
      await tabs.nth(1).click();
      await expect(year).toBeVisible();
      await year.click();
      await expect(page.getByRole('option')).toHaveCount(13);
      await page.keyboard.press('Escape');
      await expect(page.locator('.map-list-row')).toHaveCount(69);
      for (let i = 0; i < counts.length; i++) {
        const edition = 2015 + i;
        await selectOption(year, String(edition));
        const expected = shops.filter((s: any) => s.michelin_years.bib_gourmand.includes(edition));
        await expect(page.locator('.map-list-row')).toHaveCount(counts[i]);
        await expect(page.locator('.map-pin')).toHaveCount(counts[i]);
        expect(
          await page
            .locator('.map-list-row')
            .evaluateAll((rows) =>
              rows.map((r) => r.getAttribute('href')!.split('/').pop()).sort(),
            ),
        ).toEqual(expected.map((s: any) => s.id).sort());
        expect(
          await page
            .locator('.map-pin')
            .evaluateAll((pins) => pins.map((p) => p.getAttribute('title')).sort()),
        ).toEqual(expected.map((s: any) => s.name_ja).sort());
      }
      const map = await page.locator('#explore .map').boundingBox();
      const filters = await page.locator('.refinement-panel').boundingBox();
      // Search and wrapped filters change the map's viewport position. Check
      // its place in the page flow, independently of browser scroll restoration.
      expect(map!.y - (filters!.y + filters!.height)).toBeGreaterThanOrEqual(0);
      expect(map!.y - (filters!.y + filters!.height)).toBeLessThanOrEqual(32);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: `test-results/bib-years-${lang}-${width}.png` });
      await tabs.nth(2).click();
      await expect(year).toHaveCount(0);
      await expect(page.locator('.map-list-row')).toHaveCount(327);
      await tabs.nth(0).click();
      await expect(year).toHaveCount(0);
      await expect(page.locator('.map-list-row')).toHaveCount(4);
      await tabs.nth(1).click();
      await expect(year).toHaveText('2026');
      await selectOption(page.locator('.filters [role=combobox]').nth(1), 'shio');
      const filtered = shops.filter(
        (s: any) => s.michelin_years.bib_gourmand.includes(2026) && s.soup_type === 'shio',
      );
      await expect(page.locator('.map-pin')).toHaveCount(filtered.length);
      await expect(page.locator('.map-list-row')).toHaveCount(filtered.length);
      await page.locator('.filters .text-button').click();
      await expect(year).toContainText('2015–2026');
      await expect(page.locator('.map-list-row')).toHaveCount(69);
    }
  });
}
