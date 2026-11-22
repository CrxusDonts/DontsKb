import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const width of [1280, 360]) {
  test(`legacy route, safe departure and saved draft at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => {
      const origin = location.origin;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: 'fixture-only',
          expiresAt: '2099-01-01T00:00:00Z',
          user: { id: 'fixture-owner', username: 'fixture' },
          sessionId: 'fixture-session',
        }),
      );
    });
    let name = '原站点';
    await page.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url());
      let data: unknown = { items: [], total: 0, page: 1, pageSize: 20 };
      if (url.pathname === '/api/v1/publishing/site') {
        if (route.request().method() === 'PUT') name = route.request().postDataJSON().draft.name;
        data = {
          id: 'site',
          ownerId: 'fixture-owner',
          revision: 2,
          draft: {
            siteKey: 'fixture',
            name,
            tagline: '',
            role: '',
            introduction: '',
            about: {
              schemaVersion: 4,
              editor: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [] }] },
            },
            avatarAssetId: null,
            links: [],
          },
        };
      }
      await route.fulfill({ json: { code: 'success', desc: '成功', data } });
    });
    await page.goto('/tests/e2e/fixtures/blog-management.html');
    if (width === 360) {
      await expect(page.locator('header:visible').filter({ hasText: /^\s*博客(?:管理)?\s*$/ })).toHaveCount(1);
      await page.getByRole('button', { name: '打开侧栏' }).click();
      const drawer = page.getByRole('dialog', { name: '侧栏导航' });
      await expect(drawer.getByRole('link', { name: /^博客(?:管理)?$/ })).toHaveAttribute('aria-current', 'page');
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    } else {
      await expect(page.getByRole('link', { name: /^博客(?:管理)?$/ }).first()).toHaveAttribute('aria-current', 'page');
    }
    const nameInput = page.getByLabel('站点名称');
    await expect(nameInput).toHaveValue('原站点');
    await page.evaluate(
      theme => {
        document.documentElement.dataset.theme = theme;
      },
      width === 360 ? 'dark' : 'light',
    );
    if (width === 360) await expect(nameInput).toHaveCSS('color', 'rgb(234, 228, 220)');
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task17-blog-${width}.png`)
        : testInfo.outputPath('blog.png'),
    });
    await nameInput.fill('已保存草稿');
    await page
      .getByRole('link', { name: /^(?:首页|知识库)$/ })
      .first()
      .click();
    await expect(page.getByRole('dialog', { name: '站点资料尚未保存' })).toBeVisible();
    await page.getByRole('button', { name: '继续编辑' }).click();
    await expect(nameInput).toHaveValue('已保存草稿');
    await page
      .getByRole('link', { name: /^(?:首页|知识库)$/ })
      .first()
      .click();
    await page.getByRole('button', { name: '保存草稿并离开' }).click();
    await expect(page.getByRole('dialog', { name: '站点资料尚未保存' })).toHaveCount(0);
    await page.evaluate(() => (window as any).fixtureRouter.history.back());
    await expect(page.getByLabel('站点名称')).toHaveValue('已保存草稿');
  });
}
