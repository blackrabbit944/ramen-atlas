import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const image = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test('shop photos prefer check-ins, fall back to defaults, then SVG', async ({ page, request }) => {
  const { shop } = await (await request.get('/api/shops/afuri-ebisu')).json();
  const userPhoto = '/photos/00000000-0000-0000-0000-000000000000.jpg';
  const defaultPhoto = '/photos/shops/shio/test-default.jpg';
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  await page.route('**/api/shops/afuri-ebisu', (r) =>
    r.fulfill({
      json: {
        shop: { ...shop, photo_url: defaultPhoto, checkin_photo_url: userPhoto },
        checkins: [],
        nextOffset: null,
      },
    }),
  );
  await page.route('**/photos/**', (r) => r.fulfill({ contentType: 'image/png', body: image }));
  await page.goto('/zh/shops/afuri-ebisu');
  const photo = page.locator('.detail-art .shop-photo');
  await expect(photo).toHaveAttribute('src', userPhoto);
  await expect(page.locator('.stock-photo-label')).toHaveCount(0);
  await page.route('**' + userPhoto, (r) => r.fulfill({ status: 404 }));
  await page.reload();
  await expect(photo).toHaveAttribute('src', defaultPhoto);
  await expect(page.locator('.stock-photo-label')).toHaveText('汤底示意图');
  await page.route('**' + defaultPhoto, (r) => r.fulfill({ status: 404 }));
  await page.reload();
  await expect(page.locator('.detail-art .bowl-art')).toBeVisible();
  await expect(photo).toHaveCount(0);
});
