import { expect, test } from '@playwright/test';
import { loginAsOwner } from '../support/auth';

const shots = 'test-results/redesign';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('login fits both widths and ignores composing Enter before ordinary Enter submission', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/pure-login.html');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const username = page.getByLabel('用户名', { exact: true });
  const password = page.getByLabel('密码', { exact: true });
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const card = username.locator('xpath=ancestor::section');
    const box = await card.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(360);
    expect(box!.x).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await username.fill('07-01-test');
  await password.fill('fixture-only');
  await password.dispatchEvent('compositionstart');
  await password.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  await password.evaluate(input => (input.closest('form') as HTMLFormElement).requestSubmit());
  await expect(page.getByRole('alert')).toHaveCount(0);
  await password.dispatchEvent('compositionend');
  await password.press('Enter');
  await expect(page.getByRole('alert')).toContainText('无法登录');
  await expect(password).toBeFocused();
});

for (const theme of ['light', 'dark']) {
  test(`controlled toast actions stay legible and keep writing focus in ${theme}`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/toast-notice.html');
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    const notice = page.getByRole('status');
    const action = notice.getByRole('button', { name: '撤销移入回收站' });
    await expect(notice).toBeVisible();
    await expect(page.getByLabel('写作焦点')).toBeFocused();
    await expect(notice).toHaveCSS(
      'background-color',
      theme === 'light' ? 'rgba(255, 255, 255, 0.82)' : 'rgba(55, 65, 79, 0.88)',
    );
    await expect(action).toHaveCSS('color', theme === 'light' ? 'rgb(17, 17, 19)' : 'rgb(238, 241, 244)');
    await action.click();
    await expect(notice).toContainText('已恢复');
    await notice.getByRole('button', { name: '关闭通知' }).click();
    await expect(notice).toHaveCount(0);
  });
}

test('remaining pages preserve dialog focus, step edits and reference navigation in both themes', async ({ page }) => {
  test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the existing Java backend.');
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByLabel('用户名', { exact: true }).waitFor();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/login-1280-light.png` });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ animations: 'disabled', path: `${shots}/login-375-light.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAsOwner(page);
  const created: string[] = [];
  const prefix = `07-01 剩余页面 ${Date.now()}`;
  try {
    for (const title of [`${prefix} 引用目标`, `${prefix} 正文`]) {
      const id = await page.evaluate(
        async ({ title, targetId }) => {
          const modulePath = '/src/features/auth/auth-client.ts';
          const { authenticatedFetch } = await import(modulePath);
          const response = await authenticatedFetch('/api/v1/documents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title,
              operationId: crypto.randomUUID(),
              content: {
                schemaVersion: 4,
                editor: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      attrs: { blockId: crypto.randomUUID() },
                      content: [
                        { type: 'text', text: '记录阅读中的想法，保留引用的上下文。' },
                        ...(targetId
                          ? [
                              {
                                type: 'internalLink',
                                attrs: { targetDocumentId: targetId, targetBlockId: null, label: '引用目标' },
                              },
                            ]
                          : []),
                      ],
                    },
                  ],
                },
              },
            }),
          });
          if (!response.ok) throw new Error('Cannot create remaining pages test document');
          return (await response.json()).data.id as string;
        },
        { title, targetId: created[0] },
      );
      created.push(id);
    }
    await page.goto(`/documents/${created[1]}`);
    await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
    // 不改账号偏好，只覆盖当前页面的显示主题。
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await page.getByRole('button', { name: '1 个引用', exact: true }).click();
    const details = page.getByRole('complementary', { name: '页面详情', exact: true });
    await expect(details.getByRole('button', { name: `${prefix} 引用目标`, exact: true })).toBeVisible();
    await expect.poll(async () => Math.round((await details.boundingBox())!.width)).toBe(340);
    await page.screenshot({ animations: 'disabled', path: `${shots}/details-references-1280-light.png` });
    // 截图使用本地草稿响应，不修改账号设置或发布公开文章。
    await page.route('**/api/v1/publishing/site', route =>
      route.fulfill({ json: { code: 'success', desc: '成功', data: { draft: { siteKey: 'remaining-pages' } } } }),
    );
    await page.route('**/api/v1/publishing/sources/*', route =>
      route.fulfill({ json: { code: 'success', desc: '成功', data: { post: null, sourceRevision: 1 } } }),
    );
    await page.route('**/api/v1/publishing/tags*', route =>
      route.fulfill({ json: { code: 'success', desc: '成功', data: { items: [], total: 0, page: 1, pageSize: 20 } } }),
    );
    await page.route('**/api/v1/publishing/metadata-suggestions', route =>
      route.fulfill({
        json: { code: 'success', desc: '', data: { title: '公开笔记', summary: '文章摘要', slug: 'notes', tags: [] } },
      }),
    );
    const more = page.getByRole('button', { name: '更多页面操作', exact: true });
    await more.click();
    await page.getByRole('button', { name: '发布到博客', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '发布到博客', exact: true });
    const title = dialog.getByLabel('公开标题');
    await expect(title).toBeFocused();
    await title.fill('阅读笔记：保留想法与引用');
    await dialog.getByLabel('摘要', { exact: true }).fill('在发布前检查标题、摘要与公开范围。');
    await page.screenshot({ animations: 'disabled', path: `${shots}/publish-dialog-1280-light.png` });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await expect(title).toHaveCSS('color', 'rgb(238, 241, 244)');
    await expect(dialog).toHaveCSS('background-color', 'rgba(32, 37, 45, 0.96)');
    await page.screenshot({ animations: 'disabled', path: `${shots}/publish-dialog-1280-dark.png` });
    await title.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: '发布范围', exact: true })).toBeFocused();
    await dialog.getByText('更多选项', { exact: true }).click();
    await dialog.getByRole('switch', { name: '首页置顶', exact: true }).click();
    await expect(dialog.getByRole('switch', { name: '首页置顶', exact: true })).toBeChecked();
    await dialog.getByRole('button', { name: '上一步', exact: true }).click();
    await expect(title).toHaveValue('阅读笔记：保留想法与引用');
    await page.locator('[data-slot="dialog-overlay"]').click({ position: { x: 10, y: 10 } });
    await expect(dialog).toBeVisible();
    await expect(title).toHaveValue('阅读笔记：保留想法与引用');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();
  } finally {
    for (const id of [...created].reverse()) {
      const cleaned = await page.evaluate(async id => {
        const modulePath = '/src/features/auth/auth-client.ts';
        const { authenticatedFetch } = await import(modulePath);
        const response = await authenticatedFetch(`/api/v1/documents/${id}`);
        const { data } = await response.json();
        return (
          await authenticatedFetch(`/api/v1/documents/${id}/trash`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ baseRevision: data.revision }),
          })
        ).ok;
      }, id);
      expect(cleaned, 'Clean only documents created by 07-01').toBe(true);
    }
  }
});
