import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { languageForTag, languageFromAcceptLanguage } from '../src/language-detection';
import { languageNames } from '../src/i18n';
import { selectOption } from './helpers/select';

const tile = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test('browser languages distinguish Chinese scripts and fall back only to Japanese', () => {
  const cases = [
    ['zh', 'zh'],
    ['zh-CN', 'zh'],
    ['zh-SG', 'zh'],
    ['zh-TW', 'zh-tw'],
    ['zh-HK', 'zh-tw'],
    ['zh-MO', 'zh-tw'],
    ['zh-Hant', 'zh-tw'],
    ['zh-Hans-HK', 'zh'],
    ['zh-Hant-CN', 'zh-tw'],
    ['ZH-hAnT-tW', 'zh-tw'],
    ['en-US', 'en'],
    ['en-GB', 'en'],
    ['ko-KR', 'ko'],
    ['ja-JP', 'ja'],
    ['fr-FR', 'ja'],
    ['de-DE', 'ja'],
    ['es', 'ja'],
    ['', 'ja'],
    ['*', 'ja'],
    ['not a language', 'ja'],
    [undefined, 'ja'],
    [null, 'ja'],
  ] as const;
  for (const [tag, expected] of cases) expect(languageForTag(tag), String(tag)).toBe(expected);
  expect(languageFromAcceptLanguage('fr-FR, en-US;q=0.9')).toBe('ja');
  expect(languageFromAcceptLanguage('en;q=0.5,zh-TW;q=0.9,ja;q=0.1')).toBe('zh-tw');
  expect(languageFromAcceptLanguage('ja;q=0,ko-KR;q=1')).toBe('ko');
  expect(languageFromAcceptLanguage('en;q=0.8,ko;q=0.8')).toBe('en');
  expect(languageFromAcceptLanguage('en;q=2,ko;q=0.9')).toBe('ko');
  expect(languageFromAcceptLanguage('en;q=0,ko;q=0')).toBe('ja');
  expect(languageFromAcceptLanguage(null)).toBe('ja');
});

test('entry redirects honor primary Accept-Language, preserve queries and prevent cross-language caching', async ({
  request,
}) => {
  for (const [header, locale] of [
    ['zh-CN,zh;q=0.9', 'zh'],
    ['zh-TW,zh;q=0.9', 'zh-tw'],
    ['zh-HK', 'zh-tw'],
    ['en-US,en;q=0.9', 'en'],
    ['ko-KR', 'ko'],
    ['ja-JP', 'ja'],
    ['fr-FR,en;q=0.9', 'ja'],
    ['', 'ja'],
    ['*', 'ja'],
    ['en;q=0.1,zh-Hant;q=0.9', 'zh-tw'],
  ]) {
    const response = await request.get('/?source=wechat', {
      headers: { 'Accept-Language': header },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(302);
    const destination = new URL(response.headers().location);
    expect(destination.pathname).toBe(`/${locale}/`);
    expect(destination.search).toBe('?source=wechat');
    expect(response.headers().vary).toBe('Accept-Language');
    expect(response.headers()['cache-control']).toContain('no-store');
  }
  const share = await request.get('/u/ramen_reader?source=share', {
    headers: { 'Accept-Language': 'ko-KR' },
    maxRedirects: 0,
  });
  expect(share.status()).toBe(302);
  expect(new URL(share.headers().location).pathname).toBe('/ko/u/ramen_reader');
  expect(new URL(share.headers().location).search).toBe('?source=share');
  const explicit = await request.get('/zh/?source=link', {
    headers: { 'Accept-Language': 'en-US' },
    maxRedirects: 0,
  });
  expect(explicit.status()).toBe(200);
});

test('real browser locale selects the initial UI and manual selection survives navigation and reload', async ({
  browser,
}) => {
  for (const [browserLocale, expected] of [
    ['zh-CN', 'zh'],
    ['zh-TW', 'zh-tw'],
    ['zh-HK', 'zh-tw'],
    ['en-GB', 'en'],
    ['ko-KR', 'ko'],
    ['ja-JP', 'ja'],
    ['fr-FR', 'ja'],
  ] as const) {
    const context = await browser.newContext({ locale: browserLocale });
    try {
      await context.route('https://tile.openstreetmap.org/**', (r) =>
        r.fulfill({ contentType: 'image/png', body: tile }),
      );
      await context.route('https://fonts.googleapis.com/**', (r) =>
        r.fulfill({ contentType: 'text/css', body: '' }),
      );
      const page = await context.newPage();
      const origin = process.env.ATLAS_TEST_URL || 'http://127.0.0.1:8787';
      await page.goto(`${origin}/?source=browser#explore`);
      await expect(page).toHaveURL(`${origin}/${expected}/?source=browser#explore`);
      const picker = page.locator('.language-picker [role=combobox]');
      await expect(picker).toHaveText(languageNames[expected]);
      const manual = expected === 'en' ? 'zh-tw' : 'en';
      await selectOption(picker, manual);
      await expect(picker).toHaveText(languageNames[manual]);
      await page.reload();
      await expect(picker).toHaveText(languageNames[manual]);
      await page.locator('.header-nav a').nth(1).click();
      await expect(page).toHaveURL(`${origin}/${manual}/michelin`);
      await expect(picker).toHaveText(languageNames[manual]);
    } finally {
      await context.close();
    }
  }
});

test('client-side entry fallback uses navigator language and preserves the route fragment', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/ja/')).text();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-Hant-HK', 'en-US'] });
    Object.defineProperty(navigator, 'language', { get: () => 'zh-Hant-HK' });
  });
  // Simulate a static preview that serves index.html without the Worker redirect.
  await page.route('**/?source=static', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: tile }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
  await page.goto('/?source=static#explore');
  await expect(page).toHaveURL(/\/zh-tw\/\?source=static#explore$/);
  await expect(page.locator('.language-picker [role=combobox]')).toHaveText('繁體中文');
});
