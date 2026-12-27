import { test, expect } from './helpers/test';
const origin = 'http://127.0.0.1:8787';
const password = 'Account-Test-2026!';
const headers = { Origin: origin };

test('profile menu supports square avatar cropping, persistent profile edits, language switching and password changes', async ({
  page,
  playwright,
}) => {
  const username = `account_${Date.now()}`;
  expect(
    (
      await page.request.post('/api/me/profile', { headers, multipart: { name: 'Anonymous' } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await page.request.post('/api/auth/sign-up/email', {
        headers,
        data: { name: username, username, email: `${username}@example.com`, password },
      })
    ).status(),
  ).toBe(200);
  const other = await playwright.request.newContext({ baseURL: origin });
  try {
    expect(
      (
        await other.post('/api/auth/sign-in/email', {
          headers,
          data: { email: `${username}@example.com`, password },
        })
      ).status(),
    ).toBe(200);
    await page.goto('/zh/shops/afuri-ebisu');
    const trigger = page.locator('.account-trigger');
    await expect(trigger).toContainText(username);
    await expect(page.locator('.header .language-picker')).toHaveCount(0);
    const initialAvatar = await trigger.locator('img').getAttribute('src');
    expect(initialAvatar).toMatch(/^data:image\/svg\+xml/);
    await expect
      .poll(() => trigger.locator('img').evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await trigger.click();
    await expect(page.getByRole('menuitem')).toHaveText([
      '修改个人资料',
      '修改密码',
      '切换语言',
      '退出登录',
    ]);
    await page.getByRole('menuitem', { name: '修改个人资料', exact: true }).click();
    await page.getByLabel('昵称', { exact: true }).fill('东京拉面爱好者');
    const source = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 400;
      const ctx = c.getContext('2d')!;
      for (const [i, color] of ['#cc4433', '#33aa66', '#4466bb'].entries()) {
        ctx.fillStyle = color;
        ctx.fillRect((i * 800) / 3, 0, 800 / 3 + 1, 400);
      }
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.getByLabel('头像', { exact: true }).setInputFiles({
      name: 'wide.png',
      mimeType: 'image/png',
      buffer: Buffer.from(source, 'base64'),
    });
    const crop = page.getByRole('dialog', { name: '裁剪头像', exact: true });
    await expect(crop).toBeVisible();
    const canvas = crop.locator('canvas');
    await expect
      .poll(() =>
        canvas.evaluate((el) => el.getContext('2d')!.getImageData(256, 256, 1, 1).data[3]),
      )
      .toBe(255);
    const before = await canvas.evaluate((el) => el.toDataURL());
    await crop.getByRole('slider', { name: '缩放' }).fill('2');
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    expect(await canvas.evaluate((el) => el.toDataURL())).not.toBe(before);
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await crop.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({
      path: 'output/account-review/crop-mobile.png',
      animations: 'disabled',
    });
    await crop.getByRole('button', { name: '确认裁剪', exact: true }).click();
    await expect(crop).toHaveCount(0);
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('个人资料已更新。');
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(trigger).toContainText('东京拉面爱好者');
    const session = await (await page.request.get('/api/auth/get-session')).json();
    expect(session.user.username).toBe(username);
    expect(session.user.image).toMatch(/^\/photos\/.+\.webp$/);
    const dims = await page.evaluate(async (url) => {
      const response = await fetch(url);
      const img = await createImageBitmap(await response.blob());
      const result = { width: img.width, height: img.height };
      img.close();
      return result;
    }, session.user.image);
    expect(dims).toEqual({ width: 512, height: 512 });
    await page.reload();
    await expect(trigger).toContainText('东京拉面爱好者');
    await expect(trigger.locator('img')).toHaveAttribute('src', session.user.image);
    await trigger.click();
    await page.getByRole('menuitem', { name: '切换语言', exact: true }).click();
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await expect(page).toHaveURL('/en/shops/afuri-ebisu');
    await expect(page.locator('.header .language-picker')).toHaveCount(0);
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Change password', exact: true }).click();
    await page.getByLabel('Current password', { exact: true }).fill('Wrong-password!');
    await page.getByLabel('New password', { exact: true }).fill('Changed-Account-2026!');
    await page.getByLabel('Confirm new password', { exact: true }).fill('Different-Account-2026!');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('The new passwords do not match.');
    await page.getByLabel('Confirm new password', { exact: true }).fill('Changed-Account-2026!');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('The current password is incorrect.');
    await page.getByLabel('Current password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Your password has been changed.');
    expect(await (await other.get('/api/auth/get-session')).json()).toBeNull();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Edit profile', exact: true }).click();
    await page.getByRole('button', { name: 'Use default avatar', exact: true }).click();
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Your profile has been updated.');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(trigger.locator('img')).toHaveAttribute('src', initialAvatar!);
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click();
    await expect(page.locator('.header .language-picker')).toBeVisible();
    await expect(trigger).toHaveCount(0);
    expect(
      (
        await page.request.post('/api/auth/sign-in/email', {
          headers,
          data: { email: `${username}@example.com`, password },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.post('/api/auth/sign-in/email', {
          headers,
          data: { email: `${username}@example.com`, password: 'Changed-Account-2026!' },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.post('/api/me/profile', {
          headers: { Origin: 'https://evil.example' },
          multipart: { name: 'No' },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post('/api/me/profile', {
          headers,
          multipart: {
            name: '',
            avatar: { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid') },
          },
        })
      ).status(),
    ).toBe(400);
  } finally {
    await other.dispose();
  }
});

test('account menu stays within mobile and desktop layouts and supports keyboard navigation', async ({
  page,
}) => {
  await page.route('**/api/auth/get-session*', (r) =>
    r.fulfill({
      json: {
        session: { id: 'preview', userId: 'preview', expiresAt: '2027-01-01T00:00:00Z' },
        user: {
          id: 'preview',
          name: 'A'.repeat(60),
          username: 'preview',
          email: 'preview@example.com',
          image: null,
        },
      },
    }),
  );
  for (const width of [320, 390, 1440])
    for (const lang of ['zh', 'en', 'ja', 'ko', 'zh-tw']) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${lang}/`);
      const trigger = page.locator('.account-trigger');
      await expect(trigger).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      const box = await page.getByRole('menu').boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
});
