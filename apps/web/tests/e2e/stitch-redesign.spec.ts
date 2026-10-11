import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated in-memory fixtures');

for (const width of [375, 1440]) {
  test(`workspace home opens existing content, imports and creates at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem(
        'dontskb:auth:refresh:v1',
        JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
      );
    });
    await page.route('**/api/v1/auth/refresh', route =>
      route.fulfill({
        json: {
          tokenType: 'Bearer',
          accessToken: 'fixture-only',
          expiresIn: 900,
          refreshToken: 'fixture-only',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        },
      }),
    );
    await page.route('**/api/v1/navigation', route =>
      route.fulfill({
        json: {
          favorites: [],
          recent: [
            {
              documentId: 'fixture-parent',
              title: '原页面',
              previewText: '继续已有的阅读与写作。',
              updatedAt: '2026-10-11T00:00:00Z',
            },
          ],
        },
      }),
    );
    await page.goto('/tests/e2e/fixtures/page-creation.html');
    await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
    const goHome = async () => {
      if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
      await page.getByRole('link', { name: '工作区首页', exact: true }).click();
      await expect(page.getByRole('heading', { name: '今天想从哪里开始？' })).toBeVisible();
    };
    await goHome();
    const recent = page.locator('.workspace-home-recent-grid').getByRole('button');
    await expect(recent).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`home-${width}.png`), animations: 'disabled' });
    await recent.click();
    await expect(page.getByRole('heading', { name: '原页面', exact: true })).toBeVisible();
    await goHome();
    await page.getByRole('button', { name: '从 Markdown 导入', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('button', { name: '从 Markdown 导入', exact: true })).toBeFocused();
    await page.locator('.workspace-home-actions').getByRole('button', { name: '新建文章', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toBeFocused();
    await page.getByRole('textbox', { name: '页面标题' }).fill('来自首页的新文章');
    await page.getByRole('textbox', { name: '页面标题' }).press('Enter');
    await expect(page.getByRole('textbox', { name: '正文编辑器' })).toBeFocused();
  });

  test(`in-app blog management keeps real drafts, steps and filtering usable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/fixtures/blog-settings.html');
    await page.getByRole('button', { name: '博客', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '站点名称', exact: true })).toHaveValue('Donts 的博客');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(page.getByRole('heading', { name: '关于页', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: '文章管理', exact: true }).click();
    await expect(page.getByRole('list', { name: '博客文章' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`blog-management-${width}.png`), animations: 'disabled' });
    await page.getByRole('textbox', { name: '搜索博客文章', exact: true }).fill('花园');
    await expect(page.getByRole('heading', { name: '让个人知识库成为思考的花园' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '在安静的写作里整理自己的思路' })).toHaveCount(0);
  });
}
