import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const shops = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
const afuri = shops.find((s: { id: string }) => s.id === 'afuri-ebisu');

test('home searches all shops by Chinese, Japanese and English names and clears correctly', async ({
  page,
}) => {
  await page.route('**/api/shops', (r) => r.fulfill({ json: { shops, areas: [] } }));
  await page.goto('/zh/');
  const search = page.getByRole('searchbox');
  for (const query of [afuri.name_zh, afuri.name_ja, afuri.name_en.toLowerCase(), 'ＡＦＵＲＩ']) {
    await search.fill(query);
    await expect(page.locator('.map-list-row[href="/zh/shops/afuri-ebisu"]')).toBeVisible();
  }
  await search.fill('no-such-ramen-xyz');
  await expect(page.locator('.map-list-item')).toHaveCount(0);
  await page.getByRole('button', { name: '清空搜索', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator('.map-list-item')).toHaveCount(327);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
