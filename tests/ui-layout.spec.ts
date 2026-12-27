import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { selectOption } from './helpers/select';
import { branding } from '../src/branding';
import { languages } from '../src/i18n';

const shops = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
const tile = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: tile }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
  await page.route('**/api/shops', (r) =>
    r.fulfill({ json: { shops, areas: [...new Set(shops.map((s: { area: string }) => s.area))] } }),
  );
});

test('homepage shares page edges, full-width dividers and consistent control geometry', async ({
  page,
}) => {
  test.setTimeout(90_000);
  for (const width of [320, 361, 375, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const lang of languages) {
      await page.goto(`/${lang}/`);
      await expect(page.locator('.map-pin')).toHaveCount(4);
      await expect(page.locator('.brand-name')).toHaveText(branding[lang].name);
      await expect(page.locator('.brand small')).toHaveCount(0);
      const geometry = await page.evaluate(() => {
        const box = (selector: string) => {
          const element = document.querySelector<HTMLElement>(selector)!;
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        };
        const sizes = (selector: string) =>
          [...document.querySelectorAll(selector)].map((e) => ({
            width: e.getBoundingClientRect().width,
            height: e.getBoundingClientRect().height,
          }));
        return {
          header: box('.header'),
          band: box('.header-nav-band'),
          nav: box('.header-nav .header-tab'),
          brand: box('.brand'),
          brandName: box('.brand-name'),
          title: box('#home-title'),
          actions: box('.header-actions'),
          map: box('.map-layout'),
          navigation: sizes('.header-nav .header-tab'),
          categories: sizes('.map-tiers button'),
          categoryContent: [...document.querySelectorAll('.map-tiers button')].map((tab) => {
            const bounds = tab.getBoundingClientRect();
            const parts = [...tab.querySelectorAll('svg, .tier-count, .collection-label')].map(
              (part) => part.getBoundingClientRect(),
            );
            const top = Math.min(...parts.map((part) => part.top));
            const bottom = Math.max(...parts.map((part) => part.bottom));
            const meta = [...tab.querySelectorAll('svg, .tier-count')].map((part) =>
              part.getBoundingClientRect(),
            );
            return {
              above: top - bounds.top,
              below: bounds.bottom - bottom,
              metaCenter:
                (Math.min(...meta.map((part) => part.left)) +
                  Math.max(...meta.map((part) => part.right))) /
                2,
              center: (bounds.left + bounds.right) / 2,
            };
          }),
          controls: sizes(
            '.header-actions [role=combobox],.login-button,.filters [role=combobox],.home-atlas-actions [data-slot=button]',
          ),
          shopActions: sizes('.map-list-item:first-child .shop-action'),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(geometry.overflow).toBe(false);
      expect(geometry.header.left).toBe(0);
      expect(geometry.header.width).toBe(width);
      expect(Math.abs(geometry.brand.left - geometry.title.left)).toBeLessThan(1);
      expect(Math.abs(geometry.actions.right - geometry.map.right)).toBeLessThan(1);
      expect(geometry.brandName.right).toBeLessThanOrEqual(geometry.actions.left);
      expect(geometry.brandName.height).toBeLessThanOrEqual(26);
      for (const group of [geometry.navigation, geometry.categories, geometry.shopActions]) {
        const widthSpread =
          Math.max(...group.map((r) => r.width)) - Math.min(...group.map((r) => r.width));
        if (group === geometry.navigation && width > 620) {
          expect(widthSpread).toBeGreaterThan(1);
          await expect(page.locator('.header-nav')).toHaveCSS('gap', '20px');
        } else expect(widthSpread).toBeLessThan(1);
        expect(
          Math.max(...group.map((r) => r.height)) - Math.min(...group.map((r) => r.height)),
        ).toBeLessThan(1);
      }
      for (const control of geometry.controls) expect(control.height).toBe(44);
      for (const content of geometry.categoryContent) {
        expect(Math.abs(content.above - content.below)).toBeLessThanOrEqual(1.5);
        if (width <= 620) expect(Math.abs(content.metaCenter - content.center)).toBeLessThan(1);
      }
      if (width <= 1250) {
        expect(geometry.band.left).toBe(0);
        expect(geometry.band.width).toBe(width);
        const above = geometry.nav.top - geometry.band.top - 1;
        const below = geometry.band.bottom - geometry.nav.bottom;
        expect(above).toBe(12);
        expect(below).toBe(12);
      }
      if (lang === 'zh' && width === 390)
        await page
          .locator('.category-panel')
          .screenshot({ path: 'test-results/category-centering-390.png' });
      if (width === 320 || (lang === 'zh' && width === 390))
        await page
          .locator('.header')
          .screenshot({ path: `test-results/brand-${lang}-${width}.png` });
    }
  }
});

test('homepage filters keep their size after changing values and clearing', async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/en/');
    await page.locator('.map-tiers button').nth(1).click();
    const filters = page.locator('.filters [role=combobox]');
    const before = await filters.evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect().width),
    );
    await selectOption(filters.nth(0), '2026');
    await selectOption(filters.nth(1), 'shoyu');
    const clear = page.locator('.filters .text-button');
    await expect(clear).toBeVisible();
    const dimensions = await page
      .locator('.filters [role=combobox], .filters .text-button')
      .evaluateAll((els) =>
        els.map((e) => ({
          width: e.getBoundingClientRect().width,
          height: e.getBoundingClientRect().height,
        })),
      );
    for (const item of dimensions) expect(item.height).toBe(44);
    expect(dimensions[1].width).toBeCloseTo(dimensions[2].width, 0);
    if (width > 620) expect(dimensions.slice(0, before.length).map((r) => r.width)).toEqual(before);
    await clear.click();
    await expect(page.locator('.map-list-row')).toHaveCount(69);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});
