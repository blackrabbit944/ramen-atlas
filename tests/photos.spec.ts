import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const image = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test('introduction uses the reviewed bowl with attribution; related photos and illustrations keep the image area filled', async ({
  page,
  request,
}) => {
  const base = await (await request.get('/api/shops/afuri-ebisu')).json();
  const photo = {
    url: '/images/reading/test-reviewed-bowl.jpg',
    source_url: 'https://example.com/afuri-ebisu-review',
    publisher: 'Review publisher',
    width: 800,
    height: 600,
  };
  let editorial: (typeof photo & { subject?: 'ramen' | 'shop' }) | null = photo;
  const legacyRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/photos/')) legacyRequests.push(r.url());
  });
  await page.route('**/api/shops/afuri-ebisu', (r) =>
    r.fulfill({
      json: {
        ...base,
        shop: {
          ...base.shop,
          editorial_photo: editorial,
          photo_url: '/photos/shops/shio/stock.jpg',
          checkin_photo_url: '/photos/user-upload.jpg',
        },
        resources: {
          ...base.resources,
          long_zh: '这是一家店铺的完整介绍。\n\n介绍和真实拉面照片并排展示。',
          videos: [],
        },
        checkins: [],
        nextOffset: null,
      },
    }),
  );
  await page.route('**' + photo.url, (r) => r.fulfill({ contentType: 'image/png', body: image }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/zh/shops/afuri-ebisu');
  const figure = page.locator('.shop-editorial-photo');
  await expect(figure.locator('img')).toHaveAttribute('src', photo.url);
  await expect(figure.locator('a')).toHaveText('图片来源 · Review publisher');
  await expect(figure.locator('a')).toHaveAttribute('href', photo.source_url);
  await expect(figure.locator('a')).toHaveAttribute('rel', 'noopener noreferrer');
  const textBox = await page.locator('.long-introduction').boundingBox();
  const photoBox = await figure.boundingBox();
  expect(photoBox!.x).toBeGreaterThan(textBox!.x + textBox!.width);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const mobilePhoto = await figure.boundingBox();
    const mobileText = await page.locator('.long-introduction').boundingBox();
    expect(mobilePhoto!.y + mobilePhoto!.height).toBeLessThanOrEqual(mobileText!.y);
  }
  editorial = { ...photo, subject: 'shop' };
  await page.reload();
  await expect(figure).toHaveAttribute('data-photo-kind', 'shop');
  await expect(figure.locator('img')).toHaveAttribute('alt', /店铺相关配图/);
  await page.route('**' + photo.url, (r) => r.fulfill({ status: 404 }));
  await page.reload();
  await expect(figure).toHaveAttribute('data-photo-kind', 'illustration');
  await expect(figure.locator('img')).toHaveAttribute('src', '/illustrations/ramen-ink.png');
  await expect(figure.locator('a')).toHaveCount(0);
  await expect(page.locator('.long-introduction')).toBeVisible();
  await expect(page.locator('.detail-art, .stock-photo-label, .bowl-art')).toHaveCount(0);
  editorial = null;
  await page.reload();
  await expect(figure).toHaveAttribute('data-photo-kind', 'illustration');
  await expect(figure.locator('img')).toHaveAttribute('src', '/illustrations/ramen-ink.png');
  await expect(figure.locator('a')).toHaveCount(0);
  expect(legacyRequests).toEqual([]);
});
