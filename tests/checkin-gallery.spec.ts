import { test, expect } from './helpers/test';
import { readFileSync } from 'node:fs';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const origin = 'http://127.0.0.1:8787';

test('six-photo check-ins, automatic date, gallery editing and distinct diner counts', async ({
  page,
}) => {
  const username = `gallery_${Date.now()}`;
  const headers = { Origin: origin };
  expect(
    (
      await page.request.post('/api/auth/sign-up/email', {
        headers,
        data: {
          name: username,
          username,
          email: `${username}@example.com`,
          password: 'Gallery-Test-2026!',
        },
      })
    ).status(),
  ).toBe(200);
  const detail = async () => await (await page.request.get('/api/shops/afuri-ebisu')).json();
  const before = (await detail()).shop;
  for (let i = 0; i < 2; i++)
    await page.request.post('/api/wants', { headers, data: { shop_id: 'afuri-ebisu' } });
  expect((await detail()).shop.want_count).toBe(before.want_count + 1);
  await page.goto('/zh/shops/afuri-ebisu');
  await expect(page.locator('.shop-people')).toContainText(`${before.want_count + 1} 人想吃`);
  await page.getByRole('button', { name: '吃过', exact: true }).click();
  await expect(page.locator('input[type=date]')).toHaveCount(0);
  await page.getByRole('radio', { name: '5 / 5', exact: true }).check();
  const files = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      name: `bowl-${i}.png`,
      mimeType: 'image/png',
      buffer: png,
    }));
  const input = page.locator('input[type=file]');
  await input.setInputFiles(files(7));
  await expect(page.getByRole('alert')).toHaveText('最多只能添加 6 张照片。');
  await expect(page.locator('.photo-preview')).toHaveCount(0);
  await input.setInputFiles(files(6));
  await expect(page.locator('.photo-preview')).toHaveCount(6);
  await page.getByRole('button', { name: '移除照片 2', exact: true }).click();
  await expect(page.locator('.photo-preview')).toHaveCount(5);
  await input.setInputFiles(files(1));
  await expect(page.locator('.photo-preview')).toHaveCount(6);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.locator('[role=dialog]').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: 'output/gallery-review/upload-mobile.png',
    animations: 'disabled',
  });
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/checkins') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '保存打卡', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const created = await response.json();
  expect(created.photo_urls).toHaveLength(6);
  expect(new Set(created.photo_urls).size).toBe(6);
  expect(created.photo_url).toBe(created.photo_urls[0]);
  for (const url of created.photo_urls) expect((await page.request.get(url)).status()).toBe(200);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.checkin-entry').filter({ hasText: username }).locator('img'),
  ).toHaveCount(6);
  let data = await detail();
  expect(data.my_review.visited_at).toBe(
    new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10),
  );
  expect(data.shop.want_count).toBe(before.want_count);
  expect(data.shop.eaten_count).toBe(before.eaten_count + 1);
  await expect(page.locator('.shop-people')).toContainText(`${before.eaten_count + 1} 人吃过`);
  await page.getByRole('button', { name: /已吃过/ }).click();
  await expect(page.locator('.photo-preview')).toHaveCount(6);
  await page.getByRole('button', { name: '移除照片 1', exact: true }).click();
  await page.getByRole('button', { name: '保存打卡', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  data = await detail();
  expect(data.my_review.photo_urls).toEqual(created.photo_urls.slice(1));
  expect(data.shop.eaten_count).toBe(before.eaten_count + 1);
  expect(data.shop.checkin_count).toBe(before.checkin_count + 2);
  const mine = await (await page.request.get('/api/me/checkins')).json();
  expect(mine.checkins.find((c: { id: string }) => c.id === created.id).photo_urls).toHaveLength(6);
  await page.goto('/zh/me');
  await expect(page.locator('.visited-shop .checkin-photos img')).toHaveCount(5);
  await page.screenshot({
    path: 'output/gallery-review/journal-mobile.png',
    animations: 'disabled',
  });
  // Both count and ownership limits are enforced by the API, independently of the UI.
  const tooMany = await page.evaluate(async () => {
    const f = new FormData();
    f.set('shop_id', 'afuri-ebisu');
    f.set('rating', '5');
    for (let i = 0; i < 7; i++)
      f.append('photo', new Blob(['bad'], { type: 'image/png' }), 'x.png');
    const r = await fetch('/api/checkins', { method: 'POST', body: f });
    return { status: r.status, body: await r.json() };
  });
  expect(tooMany).toEqual({ status: 400, body: { error: 'PHOTO_LIMIT' } });
  expect(
    (
      await page.request.post('/api/checkins', {
        headers,
        data: { shop_id: 'afuri-ebisu', rating: 5, retained_photos: ['/photos/not-owned.png'] },
      })
    ).status(),
  ).toBe(400);
});
