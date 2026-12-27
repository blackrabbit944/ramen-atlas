import { test, expect } from '@playwright/test';

test('Gokan guide shows verified location, complete transit, reading links and Google map in every locale', async ({
  page,
  request,
}) => {
  const detail = await (await request.get('/api/shops/japanese-ramen-gokan')).json();
  expect(detail.shop.lat).toBeCloseTo(35.733029, 6);
  expect(detail.shop.lng).toBeCloseTo(139.717903, 6);
  expect(detail.resources.guide.links).toHaveLength(7);
  expect(detail.resources.long_zh).toContain('目前不提供沾面');
  expect(detail.shop.station).toBe('池袋');
  const frames: string[] = [];
  await page.route('https://www.google.com/maps/embed?**', (r) => {
    frames.push(r.request().url());
    return r.fulfill({ contentType: 'text/html', body: '<p>Google Maps test fixture</p>' });
  });
  for (const lang of ['zh', 'zh-tw', 'ja', 'en', 'ko']) {
    await page.setViewportSize({ width: 320, height: 1000 });
    await page.goto(`/${lang}/shops/japanese-ramen-gokan`);
    await expect(page.locator('.google-map-frame')).toHaveAttribute(
      'src',
      detail.resources.guide.google_embed_url,
    );
    await page.locator('.shop-google-map').scrollIntoViewIfNeeded();
    await expect(page.locator('.google-map-open')).toBeVisible();
    const map = new URL((await page.locator('.google-map-open').getAttribute('href'))!);
    expect(map.origin).toBe('https://www.google.com');
    expect(map.searchParams.get('query_place_id')).toBe(detail.resources.guide.google_place_id);
    expect(map.searchParams.get('query')).toContain('東池袋2-57-2');
    await expect(page.locator('.maplibregl-map')).toHaveCount(0);
    await expect(page.locator('.shop-access li')).toHaveCount(detail.shop.access.length);
    await expect(page.locator('.shop-access a, .shop-access button')).toHaveCount(0);
    const links = page.locator('.shop-reading li a');
    await expect(links).toHaveCount(7);
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(link.locator('.reading-description')).not.toBeEmpty();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  expect(frames.length).toBeGreaterThan(0);
});

test('an untrusted embed never loads and the Google Maps button remains available', async ({
  page,
  request,
}) => {
  const detail = await (await request.get('/api/shops/japanese-ramen-gokan')).json();
  detail.resources.guide.google_embed_url = 'https://evil.example/maps/embed?pb=x';
  detail.resources.guide.links.push({
    ...detail.resources.guide.links[0],
    url: 'javascript:alert(1)',
  });
  await page.route('**/api/shops/japanese-ramen-gokan', (r) => r.fulfill({ json: detail }));
  await page.goto('/zh/shops/japanese-ramen-gokan');
  await expect(page.locator('.google-map-frame')).toHaveCount(0);
  await expect(page.locator('.google-map-open')).toHaveAttribute(
    'href',
    /google.com\/maps\/search/,
  );
  await expect(page.locator('.shop-reading li a')).toHaveCount(7);
});

test('shop order, ratings sidebar, blue header and source covers adapt to phone and desktop', async ({
  page,
}) => {
  await page.route('https://www.google.com/maps/embed?**', (r) =>
    r.fulfill({ contentType: 'text/html', body: 'Map' }),
  );
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/zh/shops/japanese-ramen-gokan');
    // The header renders before the asynchronous shop detail. Wait for the
    // complete detail before measuring its sections on slower CI machines.
    await expect(page.locator('.shop-reading li')).toHaveCount(7);
    await expect(page.locator('.header')).toHaveCSS('background-color', 'rgb(18, 56, 160)');
    for (const selector of [
      '.brand',
      '.brand-icon',
      '.header-tab',
      '.language-trigger',
      '.login-button',
    ]) {
      for (const item of await page.locator('.header').locator(selector).all())
        await expect(item).toHaveCSS('color', 'rgb(255, 255, 255)');
    }
    const boxes = await page.evaluate(() => {
      const rect = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      return {
        ordered: [
          '.shop-hero h1',
          '.shop-awards',
          '.online-introduction',
          '.shop-facts',
          '.related-videos',
          '.shop-google-map',
          '.shop-access',
          '.shop-reading',
        ].map(rect),
        editorial: rect('.shop-editorial'),
        ratings: rect('.shop-reviews'),
      };
    });
    for (let i = 1; i < boxes.ordered.length; i++)
      expect(boxes.ordered[i].top).toBeGreaterThanOrEqual(boxes.ordered[i - 1].bottom);
    if (width > 850) {
      expect(boxes.ratings.left).toBeGreaterThan(boxes.editorial.right);
      expect(boxes.ordered[1].top).toBeCloseTo(boxes.ratings.top, 0);
    } else expect(boxes.ratings.top).toBeGreaterThanOrEqual(boxes.editorial.bottom);
    for (const box of boxes.ordered.slice(4)) {
      expect(box.left).toBeCloseTo(boxes.editorial.left, 0);
      expect(box.right).toBeCloseTo(boxes.editorial.right, 0);
    }
    const rows = await page.locator('.shop-reading li').evaluateAll((items) =>
      items.map((item) => {
        const text = item.querySelector('.reading-copy')!.getBoundingClientRect();
        const image = item.querySelector('.reading-image')!.getBoundingClientRect();
        return {
          textRight: text.right,
          imageLeft: image.left,
          top: item.getBoundingClientRect().top,
          bottom: item.getBoundingClientRect().bottom,
        };
      }),
    );
    for (const [i, row] of rows.entries()) {
      expect(row.textRight).toBeLessThan(row.imageLeft);
      if (i) expect(row.top).toBeGreaterThanOrEqual(rows[i - 1].bottom);
    }
    const images = page.locator('.reading-image img');
    await expect(images).toHaveCount(7);
    for (const img of await images.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      await expect(img).toHaveCSS('filter', 'none');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test('broken reading covers disappear while their useful links stay accessible', async ({
  page,
}) => {
  await page.route('**/images/reading/**', (r) => r.fulfill({ status: 404 }));
  await page.goto('/zh/shops/japanese-ramen-gokan');
  for (const link of await page.locator('.shop-reading li a').all())
    await link.scrollIntoViewIfNeeded();
  await expect(page.locator('.reading-image')).toHaveCount(0);
  const widths = await page.locator('.shop-reading li a').evaluateAll((links) =>
    links.map((link) => ({
      row: link.getBoundingClientRect().width,
      text: link.querySelector('.reading-copy')!.getBoundingClientRect().width,
    })),
  );
  for (const width of widths) expect(width.text).toBeCloseTo(width.row, 0);
  await expect(page.locator('.shop-reading li a')).toHaveCount(7);
});
