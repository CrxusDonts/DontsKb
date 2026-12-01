import { join } from 'node:path';
import { exerciseBlogCover } from './support/blog-cover';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test.beforeEach(async ({ page }) => {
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
});
for (const width of [1280, 360]) {
  test(`legacy route, safe departure and saved draft at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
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
    if (width === 360) {
      const foreground = await page.evaluate(() => {
        const sample = document.createElement('span');
        sample.style.color = 'var(--kb-fg)';
        document.body.append(sample);
        const color = getComputedStyle(sample).color;
        sample.remove();
        return color;
      });
      await expect(nameInput).toHaveCSS('color', foreground);
    }
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `task17-blog-${width}.png`)
        : testInfo.outputPath('blog.png'),
    });
    await nameInput.fill('已保存草稿');
    const goToKnowledge = async () => {
      const link = page.getByRole('link', { name: /^(?:首页|知识库)$/ }).first();
      if (width === 360 && !(await link.isVisible())) await page.getByRole('button', { name: '打开侧栏' }).click();
      await link.click();
    };
    await goToKnowledge();
    await expect(page.getByRole('dialog', { name: '站点资料尚未保存' })).toBeVisible();
    await page.getByRole('button', { name: '继续编辑' }).click();
    await expect(nameInput).toHaveValue('已保存草稿');
    await goToKnowledge();
    await page.getByRole('button', { name: '保存草稿并离开' }).click();
    await expect(page.getByRole('dialog', { name: '站点资料尚未保存' })).toHaveCount(0);
    await page.evaluate(() => (window as any).fixtureRouter.history.back());
    await expect(page.getByLabel('站点名称')).toHaveValue('已保存草稿');
  });
}

test('a pending tag directory and its slow associations yield to the latest tag selection', async ({ page }) => {
  let releaseCatalog!: () => void;
  const catalogWait = new Promise<void>(resolve => {
    releaseCatalog = resolve;
  });
  let releaseFirstTag!: () => void;
  const firstTagWait = new Promise<void>(resolve => {
    releaseFirstTag = resolve;
  });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    let items: unknown[] = [];
    if (url.pathname.endsWith('/publishing/tags')) {
      await catalogWait;
      items = ['AI', '写作'].map(name => ({ name, slug: name === 'AI' ? 'ai' : 'writing', names: [name], count: 1 }));
    }
    if (url.pathname.endsWith('/publishing/posts') && url.searchParams.has('tag')) {
      const slug = url.searchParams.get('tag')!;
      if (slug === 'ai') await firstTagWait;
      items = [
        {
          id: slug,
          sourceDocumentId: slug,
          revision: 1,
          metadata: { title: slug === 'ai' ? '旧标签文章' : '写作文章', tags: [] },
        },
      ];
    }
    const data = url.pathname.endsWith('/publishing/site')
      ? null
      : { items, total: items.length, page: 1, pageSize: 50 };
    await route.fulfill({ json: { code: 'success', desc: '', data } });
  });
  try {
    await page.goto('/tests/e2e/fixtures/blog-management.html');
    await page.getByRole('tab', { name: '标签管理' }).click();
    const directory = page.getByRole('tabpanel', { name: '标签管理' });
    await expect(directory.getByRole('status')).toContainText('正在读取标签');
    await expect(directory.getByText(/在这里统一管理/)).toHaveCount(0);
    releaseCatalog();
    await directory.getByRole('button', { name: '关联文章 AI' }).click();
    const firstDialog = page.getByRole('dialog', { name: '关联文章 · AI' });
    await expect(firstDialog.getByRole('status')).toContainText('正在读取关联文章');
    await firstDialog.getByRole('button', { name: '关闭标签管理' }).click();
    await directory.getByRole('button', { name: '关联文章 写作' }).click();
    const latest = page.getByRole('dialog', { name: '关联文章 · 写作' });
    await expect(latest.getByRole('link', { name: '写作文章' })).toBeVisible();
    releaseFirstTag();
    await expect(latest.getByRole('link', { name: '旧标签文章' })).toHaveCount(0);
  } finally {
    releaseCatalog();
    releaseFirstTag();
  }
});

for (const width of [1280, 390]) {
  test(`publishes the current document directly with editable AI suggestions and a private preview at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const requests: string[] = [];
    let suggestionInput: unknown;
    let metadata: Record<string, unknown> = {};
    // The document shell also reads the current account and sidebar resources on mount.
    await page.route('**/api/v1/**', async route => {
      const data =
        new URL(route.request().url()).pathname === '/api/v1/auth/me'
          ? { id: 'fixture-owner', username: 'fixture' }
          : { items: [], total: 0, page: 1, pageSize: 20 };
      await route.fulfill({ json: { code: 'success', desc: '', data } });
    });
    await page.route('**/api/v1/publishing/**', async route => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1/publishing/', '');
      requests.push(path);
      let data: unknown;
      if (path === 'site') data = { draft: { siteKey: 'fixture' } };
      else if (path === 'sources/fixture-parent') data = { post: null, sourceRevision: 1 };
      else if (path === 'tags') data = { items: [], total: 0, page: 1, pageSize: 50 };
      else if (path === 'metadata-suggestions') {
        suggestionInput = route.request().postDataJSON();
        data = { title: '公开写作笔记', summary: '本次正文的摘要', slug: 'writing-notes', tags: ['写作'] };
      } else if (path === 'posts/drafts') {
        const body = route.request().postDataJSON();
        expect(body.sourceDocumentId).toBe('fixture-parent');
        metadata = body.metadata;
        data = { id: 'post', sourceDocumentId: body.sourceDocumentId, revision: 1, metadata };
      } else if (path === 'previews') {
        data = {
          preview: { id: 'preview', projection: { warnings: [] }, resources: [] },
          html: '<article>已编辑的公开标题</article>',
        };
      } else throw new Error('Unexpected publishing request ' + path);
      await route.fulfill({ json: { code: 'success', desc: '', data } });
    });
    await page.route('**/blog-preview', route =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>
    const nonce = location.hash.slice(1);
    addEventListener('message', event => {
      if (event.data.type === 'blog-preview' && event.data.nonce === nonce) {
        document.body.innerHTML = event.data.html;
        parent.postMessage({ type: 'blog-preview-rendered', nonce }, '*');
      }
    });
    parent.postMessage({ type: 'blog-preview-ready', nonce }, '*');
  </script>`,
      }),
    );
    await page.goto('/tests/e2e/fixtures/page-creation.html');
    const editor = page
      .getByRole('textbox', { name: '正文编辑器', exact: true })
      .and(page.locator('[contenteditable="true"]'));
    await editor.fill('当前文档的正文。');
    const more = page.getByRole('button', { name: '更多页面操作', exact: true });
    await more.click();
    await page.getByRole('button', { name: '发布到博客', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '发布到博客' });
    await expect(dialog.getByLabel('公开标题')).toHaveValue('公开写作笔记');
    expect(suggestionInput).toEqual({ title: '原页面', text: '当前文档的正文。' });
    await expect(dialog.getByLabel('摘要', { exact: true })).toHaveValue('本次正文的摘要');
    await expect(dialog.getByRole('button', { name: '移除标签 写作' })).toBeVisible();
    await expect(page.getByRole('list', { name: '博客文章' })).toHaveCount(0);
    await dialog.getByLabel('公开标题').fill('已编辑的公开标题');
    await dialog.getByRole('button', { name: '下一步' }).click();
    const coverAssetId = await exerciseBlogCover(page, dialog);
    await dialog.getByRole('button', { name: '保存文章并预览' }).click();
    await expect(dialog.getByRole('button', { name: '确认发布这个版本' })).toBeEnabled();
    await expect(page.frameLocator('iframe[title="博客发布预览"]').getByText('已编辑的公开标题')).toBeVisible();
    expect(metadata).toMatchObject({
      coverAssetId,
      title: '已编辑的公开标题',
      slug: expect.stringMatching(/^writing-notes-/),
    });
    expect(requests).not.toContain('posts');
    expect(requests).not.toContain('publications');
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(more).toBeFocused();
  });
}
