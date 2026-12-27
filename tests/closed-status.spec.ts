import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const seed = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
const closed = {
  ...seed.find((s: { id: string }) => s.id === 'ginza-hachigou'),
  history_status: 'closed',
  rating_count: 0,
};
test('closed shops remain visible with a localized badge and their introduction and awards', async ({
  page,
  request,
}) => {
  const detail = await (await request.get('/api/shops/ginza-hachigou')).json();
  detail.shop = { ...detail.shop, history_status: 'closed' };
  await page.route('**/api/shops', (r) => r.fulfill({ json: { shops: [closed], areas: [] } }));
  await page.route('**/api/shops/ginza-hachigou', (r) => r.fulfill({ json: detail }));
  for (const [lang, label] of [
    ['zh', '已闭店'],
    ['en', 'Closed'],
  ]) {
    await page.goto(`/${lang}/#explore`);
    const card = page.locator(`.map-list-row[href="/${lang}/shops/ginza-hachigou"]`);
    await expect(card).toBeVisible();
    await expect(card.locator('.status-closed')).toHaveText(label);
    await page.locator('#explore .map-pin').click();
    await expect(page.locator('.map-shop-card .status-closed')).toHaveText(label);
    await page.locator('.map-shop-details').click();
    await expect(page.locator('.shop-hero .status-closed')).toHaveText(label);
    await expect(page.locator('.shop-awards')).toBeVisible();
    await expect(page.locator('.long-introduction')).not.toBeEmpty();
    await expect(page.locator('.shop-reading li')).toHaveCount(4);
  }
});
