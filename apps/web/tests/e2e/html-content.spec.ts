import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        sessionId: 'html-fixture',
        refreshToken: 'fixture-only-not-real',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    ),
  );
  await page.route('**/api/v1/auth/refresh', route =>
    route.fulfill({
      json: {
        tokenType: 'Bearer',
        accessToken: 'fixture-only-not-real',
        expiresIn: 900,
        refreshToken: 'fixture-only-not-real',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      },
    }),
  );
  await page.route('**/api/v1/assets/config', route =>
    route.fulfill({ json: { directUpload: false, htmlExcludedOrigins: ['https://storage.fixture.test'] } }),
  );
  await page.route('**/api/v1/auth/me', route =>
    route.fulfill({
      json: { userId: '20000000-0000-4000-8000-000000000001', workspaceId: '10000000-0000-4000-8000-000000000002' },
    }),
  );
  await page.goto('/tests/e2e/fixtures/html.html');
});

test('HTML inserts after preview, supports interaction and one undo, and remains read-only', async ({ page }) => {
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('/html');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('标题 · 必填', { exact: true }).fill('交互示例');
  await dialog
    .getByRole('textbox', { name: 'HTML 代码', exact: true })
    .fill('<button onclick="this.textContent=\'已点击\'">点击</button>');
  await dialog.getByRole('button', { name: '刷新预览' }).click();
  await expect(page.getByLabel('上传次数')).toHaveText('0');
  await expect(dialog.frameLocator('iframe').frameLocator('iframe').getByRole('button')).toBeVisible();
  await page.screenshot({ path: '/private/tmp/dontskb-html-desktop.png' });
  await dialog.getByRole('button', { name: '插入文章' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('正文快照')).toContainText('htmlEmbed');
  await expect(page.getByLabel('上传次数')).toHaveText('1');
  const button = page.frameLocator('iframe').frameLocator('iframe').getByRole('button');
  await button.click();
  await expect(button).toHaveText('已点击');
  await editor.focus();
  await page.keyboard.press('Meta+z');
  await expect(page.getByLabel('正文快照')).not.toContainText('htmlEmbed');
  await page.keyboard.press('Meta+Shift+z');
  await expect(page.getByLabel('正文快照')).toContainText('htmlEmbed');
  await page.getByRole('button', { name: '切换只读' }).click();
  await expect(page.getByRole('button', { name: '编辑 HTML' })).toHaveCount(0);
});

test('mobile draft survives Escape and reopening without uploading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.tiptap').click();
  await page.keyboard.type('/html');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'HTML 代码', exact: true }).fill('<h1>保留草稿</h1>');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.locator('summary').filter({ hasText: '插入' }).click();
  await page.getByRole('button', { name: '插入 HTML', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'HTML 代码', exact: true })).toHaveValue('<h1>保留草稿</h1>');
  await expect(page.getByLabel('上传次数')).toHaveText('0');
  expect(await dialog.evaluate(element => element.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/private/tmp/dontskb-html-mobile.png' });
});

test('standalone page recovers an unknown create acknowledgment with the same asset and operation', async ({
  page,
}) => {
  await page.getByRole('button', { name: '保存 HTML 页面' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('标题 · 必填', { exact: true }).fill('独立 HTML');
  await dialog.getByRole('textbox', { name: 'HTML 代码', exact: true }).fill('<h1>独立页面</h1>');
  await dialog.getByRole('button', { name: '保存为页面' }).click();
  await expect(dialog.getByRole('alert')).toContainText('模拟响应丢失');
  await expect(page.getByLabel('页面数')).toHaveText('1');
  await expect(dialog.getByLabel('标题 · 必填', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '保存为页面' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('创建页面')).not.toHaveText('');
  await expect(page.getByLabel('页面数')).toHaveText('1');
  await expect(page.getByLabel('上传次数')).toHaveText('1');
});
