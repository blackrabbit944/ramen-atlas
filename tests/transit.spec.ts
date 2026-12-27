import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { selectOption } from './helpers/select';
import type { Shop } from '../src/types';

const image = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const lines = JSON.parse(
  readFileSync(new URL('../db/transit/lines.json', import.meta.url), 'utf8'),
);

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  await page.route('https://i.ytimg.com/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
  await page.route('https://www.youtube.com/embed/**', (r) => r.abort());
});

test('API covers the dataset with multi-station access and intersects line/ward filters', async ({
  request,
}) => {
  const { shops }: { shops: Shop[] } = await (await request.get('/api/shops')).json();
  expect(shops).toHaveLength(327);
  const knownLines = new Set(lines.map((line: { id: string }) => line.id));
  for (const line of lines) expect(line.color).toMatch(/^#[0-9A-F]{6}$/);
  for (const shop of shops) {
    expect(shop.access?.length, shop.id).toBeGreaterThan(0);
    expect(new Set(shop.access!.map((s) => s.station_id)).size).toBe(shop.access!.length);
    for (const station of shop.access!) {
      expect(station.station_name).toBeTruthy();
      expect(station.line_ids.length).toBeGreaterThan(0);
      expect(new Set(station.line_ids).size).toBe(station.line_ids.length);
      for (const id of station.line_ids) expect(knownLines.has(id)).toBe(true);
      if (station.walk_minutes === null) {
        expect(station.distance_m).toBeNull();
        expect(station.walk_estimate).toBe(false);
      } else {
        expect(station.walk_minutes).toBeGreaterThan(0);
        expect(station.walk_minutes).toBeLessThanOrEqual(30);
        expect(station.walk_estimate).toBe(true);
      }
    }
  }
  for (const line of ['11302', '28002']) {
    const { shops: filtered }: { shops: Shop[] } = await (
      await request.get(`/api/shops?line=${line}`)
    ).json();
    const expected = shops.filter((s) =>
      s.access!.some((station) => station.line_ids.includes(line)),
    );
    expect(filtered.map((s) => s.id)).toEqual(expected.map((s) => s.id));
    expect(filtered.some((s) => s.id === 'nakiryu')).toBe(true);
    const { shops: combined } = await (
      await request.get(`/api/shops?line=${line}&area=${encodeURIComponent('豊島区')}`)
    ).json();
    expect(combined.map((s: Shop) => s.id)).toEqual(
      expected.filter((s) => s.area === '豊島区').map((s) => s.id),
    );
  }
  expect((await request.get('/api/shops?line=not-a-line')).status()).toBe(400);
  const nakiryu = shops.find((s) => s.id === 'nakiryu')!;
  expect(nakiryu.access!.find((s) => s.station_name === '大塚')!.line_ids).toContain('11302');
  expect(nakiryu.access!.find((s) => s.station_name === '新大塚')!.line_ids).toContain('28002');
  const tsuta = shops.find((s) => s.id === 'japanese-soba-noodles-tsuta')!;
  expect(tsuta.access!.filter((s) => s.station_name === '代々木上原')).toHaveLength(1);
  expect(tsuta.access!.find((s) => s.station_name === '代々木上原')!.line_ids).toEqual(
    expect.arrayContaining(['25001', '28005']),
  );
});

test('colored line selector filters pins/cards, combines with ward and soup, and resets', async ({
  page,
  request,
}) => {
  const { shops }: { shops: Shop[] } = await (await request.get('/api/shops')).json();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/zh/');
    await page.locator('.map-tiers button').nth(2).click();
    const line = page.getByRole('combobox', { name: '线路', exact: true });
    await selectOption(line, '11302');
    await expect(line.locator('.rail-dot')).toHaveCSS('background-color', 'rgb(154, 205, 50)');
    const served = shops.filter((s) =>
      s.access!.some((station) => station.line_ids.includes('11302')),
    );
    await expect(page.locator('.map-list-row')).toHaveCount(served.length);
    await expect(page.locator('.map-pin')).toHaveCount(served.length);
    await expect(page.locator('.map-list-row .transit-summary [data-line-id="11302"]')).toHaveCount(
      served.length,
    );
    await selectOption(page.getByRole('combobox', { name: '东京 23 区' }), '豊島区');
    await selectOption(page.locator('.filters [role=combobox]').first(), 'tantan');
    const intersection = served.filter((s) => s.area === '豊島区' && s.soup_type === 'tantan');
    expect(intersection.some((s) => s.id === 'nakiryu')).toBe(true);
    await expect(page.locator('.map-list-row')).toHaveCount(intersection.length);
    await expect(page.locator('.map-pin')).toHaveCount(intersection.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `test-results/transit-filter-${width}.png`, fullPage: true });
    await page.locator('.filters .text-button').click();
    await expect(page.locator('.map-list-row')).toHaveCount(327);
    await expect(line).toHaveText('全部线路');
    await selectOption(line, '28002');
    await expect(line.locator('.rail-dot')).toHaveCSS('background-color', 'rgb(230, 0, 18)');
    await expect(page.locator('.map-list-row[href="/zh/shops/nakiryu"]')).toHaveCount(1);
    await line.click();
    const menu = await page.getByRole('listbox').boundingBox();
    expect(menu!.x).toBeGreaterThanOrEqual(0);
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(line).toBeFocused();
    await page.locator('.map-tiers button').first().click();
    await expect(page.locator('.refinement-panel')).toHaveCount(0);
    await expect(page.locator('.map-list-row')).toHaveCount(4);
    await expect(page.locator('.map-list-row .transit-summary')).toHaveCount(4);
  }
});

test('shop access shows every station and line without route links or collapsing in every locale', async ({
  page,
  request,
}) => {
  const { shop }: { shop: Shop } = await (await request.get('/api/shops/nakiryu')).json();
  const headers = {
    ja: '駅からのアクセス',
    zh: '车站与交通',
    'zh-tw': '車站與交通',
    ko: '역에서 찾아가기',
    en: 'Stations & access',
  };
  for (const [lang, heading] of Object.entries(headers)) {
    await page.setViewportSize({ width: 320, height: 1000 });
    await page.goto(`/${lang}/shops/nakiryu`);
    const panel = page.locator('.shop-access');
    await expect(panel.locator('h2')).toHaveText(heading);
    await expect(panel.locator('li')).toHaveCount(shop.access!.length);
    await expect(panel.locator('.station-access-note')).toBeVisible();
    const yamanote = panel.locator('[data-line-id="11302"]');
    await expect(yamanote.locator('.rail-dot')).toHaveCSS('background-color', 'rgb(154, 205, 50)');
    await expect(panel.getByRole('button')).toHaveCount(0);
    await expect(panel.getByRole('link')).toHaveCount(0);
    await expect(panel.locator('li')).toHaveCount(shop.access!.length);
    for (const [index, station] of shop.access!.entries()) {
      const row = panel.locator('li').nth(index);
      await expect(row.locator('h3')).toHaveText(station.station_name);
      await expect(row.locator('.station-access-heading > span')).toContainText(
        String(station.walk_minutes),
      );
      await expect(row.locator('[data-line-id]')).toHaveCount(station.line_ids.length);
      for (const id of station.line_ids)
        await expect(row.locator(`[data-line-id="${id}"]`)).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (lang === 'zh') await panel.screenshot({ path: 'test-results/transit-detail-mobile.png' });
    await expect(panel.locator('li')).toHaveCount(shop.access!.length);
  }
});

test('unconfirmed walking times stay empty and never become zero-minute directions', async ({
  page,
}) => {
  await page.goto('/zh/shops/ramen-feel');
  const panel = page.locator('.shop-access');
  await expect(panel.locator('h3')).toHaveText('日向和田');
  await expect(panel).toContainText('步行时间待确认');
  await expect(panel.getByRole('link')).toHaveCount(0);
  await expect(panel).not.toContainText('宮ノ平');
});
