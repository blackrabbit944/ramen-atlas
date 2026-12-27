import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { leaderboardSql } from '../worker/leaderboard';
import { languages, t } from '../src/i18n';
import type { PopularUser } from '../src/types';

const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
const shops = JSON.parse(
  readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'),
).slice(0, 5);
const users: PopularUser[] = [
  'ramen_walker',
  'tokyo_bowls',
  'noodle_notes',
  'soup_traveler',
  'a_very_long_ramen_username_1234',
].map((username, i) => ({ rank: i + 1, username, visited: 5 - i }));

test('ranking counts distinct shops, excludes empty/unaddressable maps and deterministically limits to five', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      'CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, image TEXT); CREATE TABLE checkins (user_id TEXT, shop_id TEXT, created_at TEXT);',
    );
    expect(db.prepare(leaderboardSql).all()).toEqual([]);
    const insertUser = db.prepare('INSERT INTO users (id,username) VALUES (?, ?)');
    const checkin = db.prepare('INSERT INTO checkins VALUES (?, ?, ?)');
    const add = (id: string, username: string | null, visited: number, date: string) => {
      insertUser.run(id, username);
      for (let i = 0; i < visited; i++) checkin.run(id, `shop-${i}`, date);
    };
    add('1', 'leader', 4, '2026-01-01');
    db.exec("UPDATE users SET image='/photos/avatar.png' WHERE id='1'");
    add('2', 'bravo', 3, '2026-02-01');
    add('3', 'alpha', 3, '2026-02-01');
    add('4', 'older', 3, '2026-01-01');
    add('5', 'fifth', 2, '2026-01-01');
    add('6', 'repeat_visitor', 1, '2026-12-01');
    for (let i = 0; i < 100; i++) checkin.run('6', 'shop-0', '2026-12-02');
    add('7', null, 10, '2026-12-01');
    add('8', '', 10, '2026-12-01');
    add('9', 'not/a/username', 10, '2026-12-01');
    add('10', 'empty_map', 0, '2026-12-01');
    expect(db.prepare(leaderboardSql).all()).toEqual([
      { username: 'leader', image: '/photos/avatar.png', visited: 4 },
      { username: 'alpha', image: null, visited: 3 },
      { username: 'bravo', image: null, visited: 3 },
      { username: 'older', image: null, visited: 3 },
      { username: 'fifth', image: null, visited: 2 },
    ]);
    db.prepare('DELETE FROM users WHERE id = ?').run('1');
    expect(db.prepare(leaderboardSql).all()).toHaveLength(5);
    expect(db.prepare(leaderboardSql).all()[4]).toEqual({
      username: 'repeat_visitor',
      image: null,
      visited: 1,
    });
  } finally {
    db.close();
  }
});

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
});

test('all five ranked users link to public maps in every locale on mobile and desktop', async ({
  page,
}) => {
  await page.route('**/api/users/popular', (r) => r.fulfill({ json: { users } }));
  await page.route('**/api/shops', (r) => r.fulfill({ json: { shops: [], areas: [] } }));
  await page.route('**/api/users/*/map', (r) => {
    const username = r.request().url().split('/').at(-2)!;
    const user = users.find((user) => user.username === username)!;
    return r.fulfill({
      json: {
        user: { username },
        shops: shops.slice(0, user.visited),
        visited: user.visited,
        target: 327,
      },
    });
  });
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const lang of languages) {
      await page.goto(`/${lang}/`);
      const panel = page.locator('.popular-users');
      await expect(panel.getByRole('heading')).toHaveText(t(lang, 'popularUsers'));
      const links = panel.getByRole('link');
      await expect(links).toHaveCount(5);
      await expect(panel.locator('.popular-user-info strong')).toHaveText(
        users.map((user) => `@${user.username}`),
      );
      for (const [index, user] of users.entries()) {
        await expect(links.nth(index)).toHaveAttribute('href', `/${lang}/u/${user.username}`);
        await expect(links.nth(index)).toContainText(
          t(lang, 'visitedShopCount').replace('{count}', String(user.visited)),
        );
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (lang === 'zh')
        await panel.screenshot({ path: `test-results/popular-users-${width}.png` });
      await links.first().focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/${lang}/u/${users[0].username}$`));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(`@${users[0].username}`);
      await expect(page.locator('.atlas-page .map-pin')).toHaveCount(users[0].visited);
      await expect(page.getByRole('progressbar')).toHaveAttribute(
        'aria-valuenow',
        String(users[0].visited),
      );
      await expect(page.locator('.journal-entry')).toHaveCount(0);
    }
  }
});

test('loading, retry and empty leaderboard states never invent users or duplicate login prompts', async ({
  page,
}) => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let failure = true;
  await page.route('**/api/users/popular', async (r) => {
    await waiting;
    await r.fulfill(
      failure ? { status: 500, json: { error: 'SERVER_ERROR' } } : { json: { users: [] } },
    );
  });
  await page.goto('/zh/');
  const panel = page.locator('.popular-users');
  await expect(panel.locator('.popular-user-skeleton')).toHaveCount(5);
  await expect(panel.getByRole('link')).toHaveCount(0);
  release();
  await expect(panel.getByRole('alert')).toBeVisible();
  failure = false;
  await panel.getByRole('button', { name: t('zh', 'retry') }).click();
  await expect(panel.locator('.popular-users-empty')).toHaveText(t('zh', 'popularUsersEmpty'));
  await expect(panel.getByRole('link')).toHaveCount(0);
  await expect(page.locator('.home-atlas-actions a')).toHaveCount(1);
});

test('anonymous API exposes public avatars, ranks, usernames and counts matching public maps', async ({
  request,
  page,
}) => {
  const response = await request.get('/api/users/popular');
  expect(response.status()).toBe(200);
  const { users: liveUsers }: { users: PopularUser[] } = await response.json();
  expect(liveUsers.length).toBeLessThanOrEqual(5);
  expect(new Set(liveUsers.map((user) => user.username)).size).toBe(liveUsers.length);
  let previous = Infinity;
  for (const [index, user] of liveUsers.entries()) {
    expect(Object.keys(user).sort()).toEqual(['image', 'rank', 'username', 'visited']);
    expect(user.rank).toBe(index + 1);
    expect(user.visited).toBeGreaterThan(0);
    expect(user.visited).toBeLessThanOrEqual(previous);
    previous = user.visited;
    const publicMap = await request.get(`/api/users/${user.username}/map`);
    expect(publicMap.status()).toBe(200);
    const map = await publicMap.json();
    expect(map.visited).toBe(user.visited);
    expect(map.shops).toHaveLength(user.visited);
    expect(map).not.toHaveProperty('checkins');
  }
  await page.goto('/zh/');
  const panel = page.locator('.popular-users');
  if (liveUsers.length) {
    await expect(panel.getByRole('link')).toHaveCount(liveUsers.length);
    await panel.getByRole('link').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`@${liveUsers[0].username}`);
  } else {
    await expect(panel.locator('.popular-users-empty')).toBeVisible();
  }
});

test('popular users show uploaded avatars and consistent default avatars instead of initials', async ({
  page,
}) => {
  const rows = users
    .slice(0, 2)
    .map((user, i) => ({ ...user, image: i === 0 ? '/photos/test-avatar.png' : null }));
  await page.route('**/api/users/popular', (r) => r.fulfill({ json: { users: rows } }));
  await page.route('**/photos/test-avatar.png', (r) =>
    r.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: { id: 'preview', userId: 'preview', expiresAt: '2027-01-01T00:00:00Z' },
        user: {
          id: 'preview',
          name: 'Preview',
          username: rows[1].username,
          image: null,
          email: 'preview@example.com',
        },
      },
    }),
  );
  await page.goto('/zh/');
  const avatars = page.locator('.popular-user-avatar');
  await expect(avatars).toHaveCount(2);
  await expect(avatars.first()).toHaveAttribute('src', '/photos/test-avatar.png');
  await expect
    .poll(() => avatars.first().evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(avatars.nth(1)).toHaveAttribute(
    'src',
    (await page.locator('.account-trigger img').getAttribute('src'))!,
  );
  await expect(page.locator('.account-trigger')).toHaveCSS('border-top-width', '0px');
  await page.route('**/photos/test-avatar.png', (r) => r.fulfill({ status: 404 }));
  await page.reload();
  await expect(avatars.first()).toHaveAttribute('src', /^data:image\/svg\+xml/);
});
