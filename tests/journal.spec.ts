import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { journalText } from '../src/components/journal-copy';
import { languages } from '../src/i18n';

const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const shops = JSON.parse(
  readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'),
).filter((shop: { id: string }) => ['afuri-ebisu', 'ginza-hachigou'].includes(shop.id));
const entries = [
  {
    id: 'older',
    shop_id: 'afuri-ebisu',
    rating: 3,
    comment: '',
    photo_url: null,
    visited_at: '2026-01-01',
    created_at: '2026-01-01T12:00:00Z',
  },
  {
    id: 'latest',
    shop_id: 'afuri-ebisu',
    rating: 5,
    comment: '雨后的东京，柚子的清香。\n坐在窗边，慢慢吃完这一碗。',
    photo_url: '/photos/journal-test.png',
    visited_at: '2026-12-20',
    created_at: '2026-12-20T12:00:00Z',
  },
  {
    id: 'middle',
    shop_id: 'ginza-hachigou',
    rating: 4,
    comment: 'A'.repeat(1000),
    photo_url: '/photos/journal-test.png',
    visited_at: '2026-06-10',
    created_at: '2026-06-10T12:00:00Z',
  },
];
async function mockJournal(page: Page, checkins = entries) {
  await page.route('**/api/auth/get-session', (route) =>
    route.fulfill({
      json: {
        session: {
          id: 'journal-session',
          userId: 'journal-user',
          expiresAt: '2027-01-01T00:00:00Z',
        },
        user: {
          id: 'journal-user',
          name: 'Journal Reader',
          username: 'journal_reader',
          email: 'journal@example.com',
        },
      },
    }),
  );
  await page.route('**/api/me/checkins', (route) =>
    route.fulfill({
      json: {
        user: { username: 'journal_reader' },
        shops: checkins.length ? shops : [],
        visited: checkins.length ? 2 : 0,
        target: 327,
        checkins,
      },
    }),
  );
  await page.route('**/api/me/wants', (route) => route.fulfill({ json: { shops: [] } }));
  await page.route('**/api/shops', (route) => route.fulfill({ json: { shops, areas: [] } }));
  await page.route('**/photos/journal-test.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ contentType: 'text/css', body: '' }),
  );
}

test('visited shops show a map, then sorting and one row per shop with the latest record', async ({
  page,
}) => {
  await mockJournal(page);
  await page.goto('/zh/me');
  await expect(page.locator('.visited-map .map-pin')).toHaveCount(2);
  await expect(page.locator('.visited-shop')).toHaveCount(2);
  await expect(page.locator('.visited-shop').first().locator('.journal-note')).toHaveText(
    entries[1].comment,
  );
  await expect(page.locator('.visited-shop').first().locator('time')).toHaveAttribute(
    'datetime',
    '2026-12-20',
  );
  await expect(
    page.locator('.journal-mode, .journal-pagination, .journal-paper, .journal-index-card'),
  ).toHaveCount(0);
  const map = await page.locator('.visited-map').boundingBox();
  const sort = await page.locator('.visited-sort').boundingBox();
  const list = await page.locator('.visited-shop-list').boundingBox();
  expect(sort!.y).toBeGreaterThan(map!.y + map!.height);
  expect(list!.y).toBeGreaterThan(sort!.y + sort!.height);
  await page.locator('.visited-map .map-pin[title="AFURI 恵比寿"]').click();
  const title = page.locator('.visited-shop[data-shop-id="afuri-ebisu"] h3 a');
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute('href', '/zh/shops/afuri-ebisu');
});

test('map and list fit mobile and desktop in all languages, including long notes and photos', async ({
  page,
}) => {
  await mockJournal(page);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    for (const lang of languages) {
      await page.goto(`/${lang}/me`);
      await expect(page.locator('.visited-shop')).toHaveCount(2);
      await expect(page.locator('.journal-note').last()).toHaveText('A'.repeat(1000));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expect(
        page.getByRole('button', { name: journalText(lang, 'byTime'), exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      const colors = await page
        .getByRole('tab')
        .first()
        .evaluate((el) => ({
          background: getComputedStyle(el).backgroundColor,
          color: getComputedStyle(el).color,
        }));
      expect(colors).toEqual({ background: 'rgb(18, 56, 160)', color: 'rgb(255, 255, 255)' });
    }
  }
});

test('empty visited list retains map and a first-visit action', async ({ page }) => {
  await mockJournal(page, []);
  await page.goto('/zh/me');
  await expect(page.locator('.visited-map .map')).toBeVisible();
  await expect(page.locator('.visited-shop')).toHaveCount(0);
  await expect(page.locator('.journal-empty')).toContainText('你的手账，等第一碗来开篇。');
  await expect(page.locator('.journal-empty a')).toHaveAttribute('href', '/zh/');
});

test('shop title opens details without separate action links', async ({ page }) => {
  await mockJournal(page);
  await page.route('**/api/shops/afuri-ebisu', (route) =>
    route.fulfill({
      json: {
        shop: shops.find((shop: { id: string }) => shop.id === 'afuri-ebisu'),
        checkins: [],
        my_review: entries[1],
        count: 1,
        avg: 5,
        rating_distribution: { 5: 1 },
        nextOffset: null,
      },
    }),
  );
  await page.goto('/en/me');
  await expect(page.locator('.journal-entry-links')).toHaveCount(0);
  await page.locator('.visited-shop[data-shop-id="afuri-ebisu"] h3 a').click();
  await expect(page).toHaveURL('/en/shops/afuri-ebisu');
  await expect(page.getByRole('heading', { name: 'AFURI 恵比寿', exact: true })).toBeVisible();
});

test('sorting changes only visited shop order, and tabs preserve sorting and wanted covers', async ({
  page,
}) => {
  const custom = entries.map((e) => ({
    ...e,
    rating: e.id === 'latest' ? 2 : e.id === 'middle' ? 5 : 4,
  }));
  await mockJournal(page, custom);
  await page.route('**/api/me/wants', (r) => r.fulfill({ json: { shops: [shops[1], shops[0]] } }));
  await page.goto('/zh/me');
  await expect(page.locator('.journal-summary')).toHaveText(
    '我已经去过了 2 家拉面店，想去 2 家拉面店。',
  );
  const dates = page.locator('.visited-shop time');
  await expect(dates).toHaveCount(2);
  const values = () => dates.evaluateAll((es) => es.map((e) => e.getAttribute('datetime')));
  expect(await values()).toEqual(['2026-12-20', '2026-06-10']);
  const pin = page.locator('.visited-map .map-pin').first();
  await pin.evaluate((el) => el.setAttribute('data-preserved', 'true'));
  const mapTop = await page
    .locator('.visited-map')
    .evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.getByRole('button', { name: '按照我的评分', exact: true }).click();
  expect(await values()).toEqual(['2026-06-10', '2026-12-20']);
  expect(
    await page.locator('.visited-map').evaluate((el) => el.getBoundingClientRect().top + scrollY),
  ).toBe(mapTop);
  await expect(pin).toHaveAttribute('data-preserved', 'true');
  await page.getByRole('tab', { name: '我想去 2' }).click();
  await expect(page.locator('.ramen-journal')).toBeHidden();
  await expect(page.locator('.want-cover img')).toHaveCount(2);
  expect(
    await page
      .locator('.want-item')
      .evaluateAll((es) => es.map((e) => e.getAttribute('data-shop-id'))),
  ).toEqual([shops[1].id, shops[0].id]);
  await page.getByRole('tab', { name: '我去过 2' }).click();
  await expect(page.getByRole('button', { name: '按照我的评分', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '按照时间倒序', exact: true }).click();
  expect(await values()).toEqual(['2026-12-20', '2026-06-10']);
});
