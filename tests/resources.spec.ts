import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const image = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  await page.route('https://fonts.googleapis.com/**', (r) =>
    r.fulfill({ contentType: 'text/css', body: '' }),
  );
});

test('detail resources: lazy player, switching, external links and five mobile locales', async ({
  page,
  request,
}) => {
  const base = await (await request.get('/api/shops/nakiryu')).json();
  const videos = [
    { video_id: '8e7-4BfSPUw', title: 'Test video one', language: 'zh' },
    { video_id: 'cgY0fefysNg', title: 'Test video two', language: 'zh' },
    { video_id: '6YAomPj4uwk', title: 'Japanese video', language: 'ja' },
    { video_id: '9I1LoaJIiOk', title: 'Korean video', language: 'ko' },
    { video_id: 'ciqXnus1fqU', title: 'English video', language: 'en' },
  ];
  const resources = {
    long_ja: 'テスト用の長い紹介。',
    long_zh: '用于验证的长介绍。\n保留段落。',
    long_zh_tw: '用於驗證的長介紹。',
    long_ko: '테스트용 긴 소개.',
    long_en: 'Long introduction for testing.',
    official_url: 'https://example.com/ramen',
    michelin_url: 'https://guide.michelin.com/en/restaurant/test',
    videos,
  };
  await page.route('**/api/shops/nakiryu', (r) => r.fulfill({ json: { ...base, resources } }));
  await page.route('https://i.ytimg.com/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  const embeds: string[] = [];
  await page.route('https://www.youtube.com/embed/**', (r) => {
    embeds.push(r.request().url());
    return r.fulfill({ contentType: 'text/html', body: '<p>Player test fixture</p>' });
  });
  await page.goto('/zh/shops/nakiryu');
  const section = page.locator('.online-introduction');
  await expect(section.getByRole('heading')).toHaveText('店铺与拉面');
  await expect(section.locator('.long-introduction')).toHaveText(resources.long_zh);
  await expect(section.locator('.reference-links').getByRole('link')).toHaveCount(2);
  for (const link of await section.locator('.reference-links').getByRole('link').all()) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await expect(section.getByRole('link', { name: '小红书搜索' })).toHaveCount(0);
  await expect(section.getByRole('link', { name: 'Tabelog 搜索' })).toHaveCount(0);
  await expect(page.locator('.video-card')).toHaveCount(2);
  await expect(page.locator('.related-videos iframe')).toHaveCount(0);
  expect(embeds).toHaveLength(0);
  await page.getByRole('button', { name: '播放视频: Test video one' }).click();
  await expect(page.locator('.related-videos iframe')).toHaveAttribute(
    'src',
    /youtube\.com\/embed\/8e7-4BfSPUw\?/,
  );
  await page.getByRole('button', { name: '播放视频: Test video two' }).click();
  await expect(page.locator('.related-videos iframe')).toHaveCount(1);
  await expect(page.locator('.related-videos iframe')).toHaveAttribute('title', 'Test video two');
  await page.setViewportSize({ width: 390, height: 844 });
  const headings = {
    ja: '関連動画',
    zh: '相关视频',
    'zh-tw': '相關影片',
    ko: '관련 동영상',
    en: 'Related videos',
  };
  for (const [lang, heading] of Object.entries(headings)) {
    await page.goto(`/${lang}/shops/nakiryu`);
    await expect(page.locator('.related-videos h2')).toHaveText(heading);
    const language = lang === 'zh-tw' ? 'zh' : lang;
    await expect(page.locator('.video-card h3')).toHaveText(
      videos.filter((v) => v.language === language).map((v) => v.title),
    );
    const positions = await page.evaluate(() => ({
      summary: document.querySelector('.rating-summary')!.getBoundingClientRect().top,
      videos: document.querySelector('.related-videos')!.getBoundingClientRect().top,
      facts: document.querySelector('.detail-layout')!.getBoundingClientRect().top,
    }));
    expect(positions.summary).toBeLessThan(positions.videos);
    expect(positions.facts).toBeLessThan(positions.videos);
    await expect(page.locator('.long-introduction')).toHaveText(
      resources[`long_${lang.replace('-', '_')}` as keyof typeof resources] as string,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const box = await page.locator('.video-media').first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(200);
  }
});

test('missing language resources show an honest empty state; unsafe links are not rendered', async ({
  page,
  request,
}) => {
  const base = await (await request.get('/api/shops/nakiryu')).json();
  let resources: object | null = null;
  await page.route('**/api/shops/nakiryu', (r) => r.fulfill({ json: { ...base, resources } }));
  await page.goto('/zh/shops/nakiryu');
  await expect(page.locator('.online-introduction .long-introduction')).toHaveText(
    base.shop.intro_zh,
  );
  await expect(page.locator('.online-introduction .reference-links a')).toHaveCount(0);
  await expect(page.locator('.empty-language-videos')).toHaveText('暂未收录这家店的中文视频。');
  await expect(page.locator('.video-card')).toHaveCount(0);
  const searchLink = page.getByRole('link', { name: '在 YouTube 搜索这家店', exact: true });
  const searchUrl = new URL((await searchLink.getAttribute('href'))!);
  expect(searchUrl.hostname).toBe('www.youtube.com');
  expect(searchUrl.searchParams.get('search_query')).toContain(base.shop.name_ja);
  expect(searchUrl.searchParams.get('search_query')).toContain('中文');
  await expect(searchLink).toHaveAttribute('target', '_blank');
  resources = {
    official_url: 'javascript:alert(1)',
    michelin_url: 'data:text/html,test',
    videos: [{ video_id: '../invalid', title: 'invalid' }],
  };
  await page.reload();
  await expect(page.locator('.online-introduction .long-introduction')).toHaveText(
    base.shop.intro_zh,
  );
  await expect(page.locator('.online-introduction .reference-links a')).toHaveCount(0);
  await expect(page.locator('.empty-language-videos')).toBeVisible();
  await expect(page.locator('.video-card')).toHaveCount(0);
});

test('live API provides only valid video metadata and no long fields on list payloads', async ({
  request,
}) => {
  const detail = await (await request.get('/api/shops/nakiryu')).json();
  expect(detail).toHaveProperty('resources');
  if (process.env.ATLAS_TEST_URL) expect(detail.resources.videos.length).toBeGreaterThan(0);
  for (const video of detail.resources?.videos || []) {
    expect(Object.keys(video).sort()).toEqual(['language', 'title', 'video_id']);
    expect(['ja', 'zh', 'ko', 'en']).toContain(video.language);
    expect(video.video_id).toMatch(/^[A-Za-z0-9_-]{11}$/);
  }
  const { shops } = await (await request.get('/api/shops')).json();
  expect(shops[0]).not.toHaveProperty('youtube_json');
  expect(shops[0]).not.toHaveProperty('long_zh');
});

test('video gallery caps each language at eight without filling from another language', async ({
  page,
  request,
}) => {
  const base = await (await request.get('/api/shops/nakiryu')).json();
  const videos = [
    ...Array.from({ length: 9 }, (_, i) => ({
      video_id: `zh${String(i).padStart(9, '0')}`,
      title: `中文视频 ${i + 1}`,
      language: 'zh',
    })),
    { video_id: 'ja000000001', title: '日本語動画', language: 'ja' },
    { video_id: 'un000000001', title: 'Unclassified legacy video' },
  ];
  await page.route('**/api/shops/nakiryu', (r) =>
    r.fulfill({ json: { ...base, resources: { videos } } }),
  );
  await page.route('https://i.ytimg.com/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: image }),
  );
  await page.goto('/zh/shops/nakiryu');
  await expect(page.locator('.video-card')).toHaveCount(8);
  await expect(page.locator('.video-search-link')).toHaveCount(0);
  await expect(page.locator('.video-card h3')).toHaveText(
    Array.from({ length: 8 }, (_, i) => `中文视频 ${i + 1}`),
  );
  await page.goto('/ja/shops/nakiryu');
  await expect(page.locator('.video-card h3')).toHaveText(['日本語動画']);
  await page.goto('/ko/shops/nakiryu');
  await expect(page.locator('.video-card')).toHaveCount(0);
  await expect(page.locator('.empty-language-videos')).toBeVisible();
});
