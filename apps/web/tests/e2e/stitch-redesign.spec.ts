import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';
import { selectSettingsCategory } from './support/settings-navigation';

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
    await selectSettingsCategory(page, '博客');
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

for (const width of [375, 1280]) {
  test(`blog preview requires an explicit publication and recovers its receipt at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const origin = new URL(info.project.use.baseURL as string).origin;
    await page.route('**/preview', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><h1>正在准备预览</h1><p>本地隔离的站点预览</p><script>
        const nonce = location.hash.slice(1);
        addEventListener('message', event => {
          if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'blog-preview' || event.data.nonce !== nonce) return;
          document.querySelector('h1').textContent = event.data.site.name;
          parent.postMessage({ type: 'blog-preview-rendered', nonce }, location.origin);
        });
        parent.postMessage({ type: 'blog-preview-ready', nonce }, location.origin);
      </script></body></html>`,
      }),
    );
    await page.goto(`/tests/fixtures/blog-settings.html?mode=publish-unknown&blog=${encodeURIComponent(origin)}`);
    await selectSettingsCategory(page, '博客');
    await page.getByRole('textbox', { name: '站点名称', exact: true }).fill('待发布的站点资料');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('button', { name: '保存草稿并预览', exact: true }).click();
    await expect(
      page.frameLocator('iframe[title="博客发布预览"]').getByRole('heading', { name: '待发布的站点资料' }),
    ).toBeVisible();
    const confirm = page.getByRole('button', { name: '确认发布站点资料', exact: true });
    await expect(confirm).toBeEnabled();
    const publicationCount = () =>
      page.evaluate(
        () =>
          (Reflect.get(window, 'settingsAudit') as { path: string }[]).filter(
            x => x.path === '/api/v1/blog/publications',
          ).length,
      );
    expect(await publicationCount()).toBe(0);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: info.outputPath(`blog-preview-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await confirm.click();
    await page.getByRole('button', { name: '重试并确认站点发布结果', exact: true }).click();
    await expect(page.getByRole('heading', { name: '站点资料已发布', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '继续编辑', exact: true })).toBeFocused();
    const attempts = await page.evaluate(() =>
      (Reflect.get(window, 'settingsAudit') as { path: string; body: unknown }[]).filter(
        x => x.path === '/api/v1/blog/publications',
      ),
    );
    expect(attempts).toHaveLength(2);
    expect(attempts[1]!.body).toEqual(attempts[0]!.body);
  });

  test(`blog recovery and save actions remain independent at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/fixtures/blog-settings.html?mode=withdraw-unknown&long-title');
    await selectSettingsCategory(page, 'AI 与助手');
    await page.getByRole('tab', { name: '网络搜索' }).click();
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('8');
    await selectSettingsCategory(page, '博客');
    await expect(page.locator('.settings-save-actions')).toBeHidden();
    await expect(page.getByText('AI 服务配置尚未保存。')).toBeVisible();
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '关于页正文' })).toBeVisible();
    await page.getByRole('tab', { name: '文章管理', exact: true }).click();
    await page.getByRole('button', { name: '撤回', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '撤回文章', exact: true }).click();
    await expect(page.getByRole('button', { name: '重试撤回', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('textbox', { name: '搜索博客文章', exact: true }).fill('不存在的文章');
    await expect(page.getByRole('list', { name: '博客文章' })).toBeHidden();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: '重试撤回', exact: true }).click();
    await expect(page.getByText('文章已撤回。')).toBeVisible();
    await expect(page.getByRole('tab', { name: '站点资料' })).toBeEnabled();
    const attempts = await page.evaluate(() =>
      (Reflect.get(window, 'settingsAudit') as { path: string; body: unknown }[]).filter(x =>
        x.path.endsWith('/withdrawals'),
      ),
    );
    expect(attempts).toHaveLength(2);
    expect(attempts[1]!.body).toEqual(attempts[0]!.body);
    await page.getByRole('button', { name: '返回 AI 配置' }).click();
    await expect(page.getByRole('spinbutton', { name: '最多结果数' })).toHaveValue('8');
    await expect(page.getByRole('button', { name: '取消更改' })).toBeVisible();
  });

  test(`blog drafts and every management tab survive category changes at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/fixtures/blog-settings.html?mode=tags');
    await selectSettingsCategory(page, '博客');
    const contentX = (await page.locator('.settings-main').boundingBox())!.x;
    await page.getByRole('textbox', { name: '站点名称', exact: true }).fill('尚未保存的博客资料');
    await page.screenshot({ path: info.outputPath(`blog-site-${width}.png`), fullPage: true, animations: 'disabled' });
    await selectSettingsCategory(page, '通用');
    expect((await page.locator('.settings-main').boundingBox())!.x).toBe(contentX);
    await selectSettingsCategory(page, '博客');
    await expect(page.getByRole('textbox', { name: '站点名称', exact: true })).toHaveValue('尚未保存的博客资料');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '关于页正文' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`blog-about-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.getByRole('tab', { name: '文章管理', exact: true }).click();
    await expect(page.getByRole('list', { name: '博客文章' })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`blog-posts-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.getByRole('tab', { name: '标签管理', exact: true }).click();
    await expect(page.getByRole('heading', { name: '文章标签', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`blog-tags-${width}.png`), fullPage: true, animations: 'disabled' });
  });
}
