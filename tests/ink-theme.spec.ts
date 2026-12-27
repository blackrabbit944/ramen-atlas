import { test, expect } from '@playwright/test';

test('editorial theme stays white, square and readable across primary screens', async ({
  page,
}) => {
  test.setTimeout(90_000);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    for (const [name, path] of [
      ['home', '/zh/'],
      ['collection', '/zh/michelin'],
      ['detail', '/zh/shops/afuri-ebisu'],
      ['login', '/zh/login'],
    ]) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('.map-loading')).toHaveCount(0);
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
      await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      const geometry = await page.evaluate(() => {
        const visible = (element: Element) => element.getBoundingClientRect().width > 0;
        return {
          overflow: document.documentElement.scrollWidth > innerWidth,
          rounded: [
            ...document.querySelectorAll(
              'button, input, textarea, [data-slot], .panel, .map-layout',
            ),
          ]
            .filter(visible)
            .filter((element) => {
              const style = getComputedStyle(element);
              return [
                style.borderTopLeftRadius,
                style.borderTopRightRadius,
                style.borderBottomLeftRadius,
                style.borderBottomRightRadius,
              ].some((radius) => radius !== '0px');
            })
            .map((element) => element.className),
          font: getComputedStyle(document.querySelector('main h1')!).fontFamily,
        };
      });
      expect(geometry.overflow).toBe(false);
      expect(geometry.rounded).toEqual([]);
      expect(geometry.font).not.toContain('Serif');
      if (name === 'home' || name === 'login') {
        const illustration = page.locator('.editorial-art');
        await expect(illustration).toBeVisible();
        await expect
          .poll(() => illustration.evaluate((image) => (image as HTMLImageElement).naturalWidth))
          .toBeGreaterThan(0);
      }
      // Give external map tiles time to settle for the saved visual evidence.
      // Theme assertions above stay independent of external network availability.
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.screenshot({
        path: `test-results/ink-${name}-${width}.png`,
        animations: 'disabled',
      });
    }
    // Portalled menus must obey the same geometry and contrast as the page.
    await page.getByRole('combobox', { name: '界面语言' }).click();
    await expect(page.getByRole('listbox')).toHaveCSS('border-radius', '0px');
    await expect(page.getByRole('listbox')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('combobox', { name: '界面语言' })).toBeFocused();
  }
});
