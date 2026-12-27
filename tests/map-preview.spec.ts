import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const seed = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
// Keep both pins reachable after panning so selection can be tested with real clicks.
const shops = seed
  .filter((s: { id: string }) => ['nakiryu', 'ginza-hachigou'].includes(s.id))
  .map((s: object, i: number) => ({ ...s, lat: 35.69, lng: 139.71 + i * 0.006, rating_count: 0 }));
test.beforeEach(async ({ page }) => {
  await page.route('**/api/shops', (r) => r.fulfill({ json: { shops, areas: [] } }));
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: png }),
  );
});
test('pins preview localized shops without navigating; only the detail link opens the shop', async ({
  page,
}) => {
  for (const width of [320, 1440])
    for (const lang of ['zh', 'zh-tw', 'ja', 'en', 'ko']) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`/${lang}/#explore`);
      const pins = page.locator('#explore .map-pin');
      await expect(pins).toHaveCount(2);
      await pins.first().click();
      const popup = page.locator('.map-shop-card');
      await expect(popup).toBeVisible();
      await expect(popup.locator('.map-shop-details')).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(page).toHaveURL(new RegExp(`/${lang}/#explore$`));
      await expect(popup.locator('h3')).toHaveText(shops[0].name_ja);
      await expect(popup.locator('.map-shop-intro')).toHaveText(
        shops[0][`intro_${lang.replace('-', '_')}`],
      );
      await expect(pins.first()).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(async () => {
          const card = await popup.boundingBox();
          const map = await page.locator('#explore .map').boundingBox();
          return (
            !!card &&
            !!map &&
            card.x >= map.x &&
            card.y >= map.y &&
            card.x + card.width <= map.x + map.width &&
            card.y + card.height <= map.y + map.height
          );
        })
        .toBe(true);
      await pins.nth(1).click();
      await expect(popup).toHaveCount(1);
      await expect(popup.locator('h3')).toHaveText(shops[1].name_ja);
      await expect(pins.first()).toHaveAttribute('aria-expanded', 'false');
      await popup.locator('.map-shop-close').click();
      await expect(popup).toHaveCount(0);
      await expect(pins.nth(1)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(popup).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popup).toHaveCount(0);
      await expect(pins.nth(1)).toBeFocused();
      await pins.nth(1).click();
      await popup.getByRole('link').click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/shops/${shops[1].id}$`));
    }
});
test('map background and collection changes dismiss previews; shop text is never interpreted as HTML', async ({
  page,
}) => {
  await page.route('**/api/shops', (r) =>
    r.fulfill({
      json: {
        shops: shops.map((s: object) => ({
          ...s,
          intro_zh: '<img src=x onerror=alert(1)>只是文字',
        })),
        areas: [],
      },
    }),
  );
  await page.goto('/zh/#explore');
  const pin = page.locator('#explore .map-pin').first();
  await pin.click();
  await expect(page.locator('.map-shop-intro')).toHaveText('<img src=x onerror=alert(1)>只是文字');
  await expect(page.locator('.map-shop-card img')).toHaveCount(0);
  await page.locator('#explore .map').click({ position: { x: 12, y: 12 } });
  await expect(page.locator('.map-shop-card')).toHaveCount(0);
  await pin.click();
  await page.locator('.map-tiers button').nth(1).click();
  await expect(page.locator('.map-shop-card')).toHaveCount(0);
});
