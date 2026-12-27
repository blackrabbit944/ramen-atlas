import { test, expect } from './helpers/test';
import { readFileSync } from 'node:fs';
import { languages } from '../src/i18n';
import { submissionText } from '../src/components/submission-copy';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
test('submission page supports a sentence or detailed clues with photos and shows processing results', async ({
  page,
}) => {
  let verified = true;
  let submissions: any[] = [];
  const requests: FormData[] = [];
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: {
          id: 'preview',
          userId: 'preview',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
        user: {
          id: 'preview',
          username: 'preview',
          name: 'Preview',
          email: 'preview@example.com',
          emailVerified: verified,
        },
      },
    }),
  );
  await page.route('**/api/submissions', async (r) => {
    if (r.request().method() === 'POST') {
      const form = await new Response(r.request().postDataBuffer(), {
        headers: { 'Content-Type': r.request().headers()['content-type'] },
      }).formData();
      requests.push(form);
      const item = {
        id: `preview-${requests.length}`,
        description: String(form.get('description') || ''),
        name_hint: String(form.get('name') || ''),
        address_hint: String(form.get('address') || ''),
        source_url: '',
        status: 'queued',
        reason_code: '',
        result: {},
        shop_id: null,
        photos: [],
        created_at: Date.now(),
        updated_at: Date.now(),
      };
      submissions.unshift(item);
      return r.fulfill({ status: 201, json: item });
    }
    return r.fulfill({
      json: { enabled: true, user_limit: 3, remaining: 3 - requests.length, submissions },
    });
  });
  await page.goto('/zh/contribute');
  await page.getByLabel('你知道的线索').fill('浅草有一家叫日之出的拉面店，请收录。');
  await page.getByRole('button', { name: '提交核查', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已提交');
  expect(requests[0].get('description')).toContain('日之出');
  expect(requests[0].getAll('photo')).toHaveLength(0);
  await expect(page.locator('.submission-record')).toHaveCount(1);
  await page.getByRole('tab', { name: '填写详细资料' }).click();
  await page.getByLabel('店铺名字（选填）').fill('中華そば 日之出');
  await page.getByLabel('详细地址（选填）').fill('東京都台東区浅草1-2-3');
  await page
    .getByLabel('补充图片（选填）')
    .setInputFiles({ name: 'sign.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.submission-form .submission-photos img')).toHaveCount(1);
  await page.getByRole('button', { name: '提交核查', exact: true }).click();
  await expect(page.locator('.submission-record')).toHaveCount(2);
  expect(requests[1].get('name')).toBe('中華そば 日之出');
  expect(requests[1].getAll('photo')).toHaveLength(1);
  expect(requests[1].get('request_id')).not.toBe(requests[0].get('request_id'));
  submissions = [
    {
      ...submissions[0],
      status: 'accepted',
      shop_id: 'community-test',
      result: {
        name: '中華そば 日之出',
        address: '東京都台東区浅草1-2-3',
        sources: [{ url: 'https://example.com/shop', title: 'Official shop' }],
      },
    },
  ];
  for (const width of [320, 1440])
    for (const lang of languages) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${lang}/contribute`);
      await expect(
        page.getByRole('heading', { name: submissionText(lang, 'title'), exact: true }),
      ).toBeVisible();
      await expect(page.locator('.submission-shop-link')).toHaveAttribute(
        'href',
        `/${lang}/shops/community-test`,
      );
      await page.getByRole('tab', { name: submissionText(lang, 'detailed') }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (lang === 'zh')
        await page.screenshot({
          path: `output/submission-review/submission-${width}.png`,
          fullPage: true,
        });
    }
  verified = false;
  await page.goto('/zh/contribute');
  await expect(
    page.locator('.submission-warning').getByRole('link', { name: '验证邮箱' }),
  ).toHaveAttribute('href', '/zh/verify-email');
  await expect(page.getByRole('button', { name: '提交核查', exact: true })).toBeDisabled();
});
test('submission login destination is preserved and unavailable service gives clear feedback', async ({
  page,
}) => {
  await page.route('**/api/auth/get-session*', (r) => r.fulfill({ json: null }));
  await page.goto('/zh/contribute');
  await page.getByRole('link', { name: '登录后提交' }).click();
  await expect(page).toHaveURL(/\/zh\/login\?next=\/zh\/contribute$/);
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: {
          id: 'preview',
          userId: 'preview',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
        user: {
          id: 'preview',
          username: 'preview',
          name: 'Preview',
          email: 'preview@example.com',
          emailVerified: true,
        },
      },
    }),
  );
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { enabled: false, user_limit: 3, remaining: 3, submissions: [] } }),
  );
  await page.goto('/zh/contribute');
  await expect(page.getByRole('status')).toContainText('暂不可用');
  await expect(page.getByRole('button', { name: '提交核查', exact: true })).toBeDisabled();
});
