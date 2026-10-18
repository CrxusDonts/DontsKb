import type { EditorDocument } from '@dontskb/editor';
import { expect, test, type Page } from '@playwright/test';
import { captureFixture } from '../unit/features/captures/capture-fixture';

test.use({ trace: 'off', viewport: { width: 900, height: 640 } });
const id = '11111111-1111-4111-8111-111111111111';
async function fixture(page: Page, signedIn = true, withLink = false) {
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  let documentId = id;
  let revision = 1;
  let title = '插件文章';
  let content: EditorDocument = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-1' }, content: [{ type: 'text', text: '原始正文' }] }],
  };
  if (withLink)
    (content.content ??= []).push({
      type: 'paragraph',
      attrs: { blockId: 'linked-paragraph' },
      content: [
        {
          type: 'internalLink',
          attrs: { targetDocumentId: '33333333-3333-4333-8333-333333333333', targetBlockId: null, label: '另一篇文章' },
        },
      ],
    });
  await page.addInitScript(
    ({ signedIn }) => {
      if (signedIn)
        localStorage.setItem(
          'dontskb:auth:refresh:v1',
          JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
        );
      const messages: unknown[] = [];
      Object.assign(window, {
        toolMessages: messages,
        webkit: { messageHandlers: { dontsTool: { postMessage: (message: unknown) => messages.push(message) } } },
      });
    },
    { signedIn },
  );
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (['POST', 'PATCH'].includes(request.method())) writes.push({ path, body: request.postDataJSON() });
    const snapshot = () => ({
      id: documentId,
      workspaceId: 'workspace',
      title,
      revision,
      contentSchemaVersion: 2,
      content,
      updatedAt: '2026-10-18T00:00:00Z',
    });
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        json: {
          tokenType: 'Bearer',
          accessToken: 'fixture-only',
          expiresIn: 900,
          refreshToken: 'fixture-only',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        },
      });
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { userId: 'user', workspaceId: 'workspace' } });
    if (path.endsWith('/auth/logout')) return route.fulfill({ status: 204 });
    if (path.endsWith('/settings/preferences'))
      return route.fulfill({
        json: {
          userId: 'user',
          theme: 'system',
          readingFont: 'sans',
          readingWidth: 'standard',
          updatedAt: '2026-10-18T00:00:00Z',
        },
      });
    if (path.endsWith('/documents/tree'))
      return route.fulfill({
        json: { items: [{ ...snapshot(), parentId: null, sortOrder: 'a', manualSortOrder: false }] },
      });
    if (path.endsWith('/search'))
      return route.fulfill({
        json: {
          items: [{ type: 'document', documentId: id, title, snippet: '原始正文', blockId: 'paragraph-1' }],
          nextCursor: null,
        },
      });
    if (path === '/api/v1/documents' && request.method() === 'POST') {
      const input = request.postDataJSON();
      documentId = '22222222-2222-4222-8222-222222222222';
      content = input.content;
      title = input.title;
      return route.fulfill({ json: snapshot() });
    }
    if (path === `/api/v1/documents/${id}` || path === `/api/v1/documents/${documentId}`) {
      if (request.method() === 'PATCH') {
        const input = request.postDataJSON();
        content = input.content;
        title = input.title ?? title;
        revision++;
      }
      return route.fulfill({ json: snapshot() });
    }
    if (path.endsWith('/versions'))
      return route.fulfill({
        json:
          request.method() === 'POST'
            ? {
                id: 'version',
                documentId: id,
                revision,
                title,
                source: 'web',
                reason: 'checkpoint',
                summary: '',
                actorId: 'user',
                contentSchemaVersion: 2,
                createdAt: '2026-10-18T00:00:00Z',
              }
            : { items: [], nextCursor: null },
      });
    if (path.endsWith('/backlinks')) return route.fulfill({ json: { items: [] } });
    if (path.endsWith('/captures'))
      return route.fulfill({
        json: {
          items: [
            captureFixture({
              id: 'capture-1',
              displayTitle: '收集材料',
              rawText: '正文材料',
              kind: 'note',
              enrichment: null,
            }),
          ],
          nextCursor: null,
        },
      });
    if (path.endsWith('/captures/capture-1'))
      return route.fulfill({
        json: captureFixture({
          id: 'capture-1',
          displayTitle: '收集材料',
          rawText: '正文材料',
          kind: 'note',
          documentLinks: [{ documentId: id, title: '插件文章', status: 'active' }],
        }),
      });
    if (path.endsWith('/navigation')) return route.fulfill({ json: { favorites: [], recent: [] } });
    if (path.endsWith('/visit')) return route.fulfill({ status: 204 });
    if (path.endsWith('/tags')) return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { detail: `No isolated fixture: ${path}` } });
  });
  return { writes };
}

test('bridge is available while signed out and exposes no private search', async ({ page }) => {
  await fixture(page, false);
  await page.goto('/tool?mode=search');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  expect(await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'search', query: 'private' }))).toEqual({
    authenticated: false,
    items: [],
  });
  expect(await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prepareClose' }))).toEqual({
    canClose: true,
  });
  expect(await page.evaluate(() => (window as unknown as { toolMessages: unknown[] }).toolMessages)).toContainEqual({
    type: 'ready',
    version: 1,
  });
});

test('native search opens in the current editor and returns to the retained search query', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=search&q=正文');
  await page.getByRole('button', { name: /^插件文章/ }).press('Enter');
  await expect(page).toHaveURL(/mode=editor.*documentId=/);
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
  expect(
    await page.evaluate(() =>
      (window as unknown as { toolMessages: { type: string }[] }).toolMessages.filter(m => m.type === 'openDocument'),
    ),
  ).toEqual([]);
  await expect(page.getByRole('navigation', { name: '知识库工具' })).toHaveCount(0);
  for (const label of ['文章', '收集箱', '快速收集', '新建文章', '退出登录'])
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '返回搜索', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '搜索文章' })).toHaveValue('正文');
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  expect(await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'search', query: '' }))).toEqual({
    authenticated: false,
    items: [],
  });
});

test('only an explicit new window action sends one native openDocument event', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=search');
  await page.getByRole('button', { name: '在新窗口打开：插件文章' }).click();
  await expect(page).toHaveURL(/mode=search/);
  expect(
    await page.evaluate(() =>
      (window as unknown as { toolMessages: { type: string }[] }).toolMessages.filter(m => m.type === 'openDocument'),
    ),
  ).toEqual([{ type: 'openDocument', documentId: id, title: '插件文章' }]);
  await page.getByRole('button', { name: '插件文章', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('插件文章');
  await page.evaluate(() => {
    (window as unknown as { toolMessages: unknown[] }).toolMessages.length = 0;
  });
  await page.getByRole('button', { name: '新窗口打开', exact: true }).click();
  expect(
    await page.evaluate(() =>
      (window as unknown as { toolMessages: { type: string }[] }).toolMessages.filter(m => m.type === 'openDocument'),
    ),
  ).toEqual([{ type: 'openDocument', documentId: id }]);
});

test('compact editor retains focus, title/body saving and prepareClose flushing', async ({ page }, testInfo) => {
  const state = await fixture(page);
  await page.goto(`/tool?mode=editor&documentId=${id}`);
  const title = page.getByRole('textbox', { name: '页面标题' });
  const body = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(body).toHaveAttribute('contenteditable', 'true');
  await expect(page.getByRole('navigation', { name: '页面列表' })).toHaveCount(0);
  await title.fill('修改后的文章');
  await title.press('Enter');
  await expect(body).toBeFocused();
  await body.press('End');
  await body.press('ControlOrMeta+a');
  await body.pressSequentially('Plugin edited text');
  expect(await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prepareClose' }))).toEqual({
    canClose: true,
  });
  expect(state.writes.filter(write => write.path === `/api/v1/documents/${id}`)).toEqual(
    expect.arrayContaining([expect.objectContaining({ body: expect.objectContaining({ title: '修改后的文章' }) })]),
  );
  expect(JSON.stringify(state.writes)).toContain('Plugin edited text');
  await expect(page.getByRole('button', { name: '已保存', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('compact-editor.png'), fullPage: true });
});

test('capture prefill queues without replacing a draft; native close respects the composer prompt', async ({
  page,
}) => {
  const state = await fixture(page);
  await page.goto('/tool?mode=capture');
  const input = page.getByRole('textbox', { name: '收集内容' });
  await expect(input).toBeFocused();
  await input.fill('现有草稿');
  expect(
    await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prefillCapture', text: '从启动器带入的摘录' })),
  ).toEqual({ applied: true });
  await expect(input).toHaveValue('现有草稿');
  await page.getByRole('button', { name: '追加到收集内容' }).click();
  await expect(input).toHaveValue('现有草稿\n\n从启动器带入的摘录');
  const closing = page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prepareClose' }));
  await page.getByRole('button', { name: '继续收集', exact: true }).click();
  expect(await closing).toEqual({ canClose: false });
  expect(state.writes.filter(write => write.path === '/api/v1/captures')).toHaveLength(0);
});

test('inbox inspection stays in compact plugin route', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=inbox');
  await page.getByRole('link', { name: '打开卡片：收集材料' }).click();
  await expect(page.getByRole('region', { name: '卡片详情' })).toBeVisible();
  await expect(page).toHaveURL(/\/tool\?mode=inbox/);
  await page.getByRole('link', { name: '插件文章', exact: true }).click();
  await expect(page).toHaveURL(/mode=editor.*documentId=/);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('插件文章');
  await expect(page.getByRole('navigation', { name: '页面列表' })).toHaveCount(0);
});

test('authentication connection failure has an actionable retry', async ({ page }) => {
  await fixture(page);
  let unavailable = true;
  await page.route('**/api/v1/auth/refresh', route =>
    unavailable ? route.fulfill({ status: 503, json: { detail: 'fixture offline' } }) : route.fallback(),
  );
  await page.goto('/tool?mode=search');
  await expect(page.getByRole('alert').filter({ hasText: '无法连接知识库' })).toBeVisible();
  unavailable = false;
  await page.getByRole('button', { name: '重试连接' }).click();
  await expect(page.getByRole('button', { name: '插件文章', exact: true })).toBeVisible();
});

test('pending native capture text is protected on logout before it joins a durable draft', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=capture');
  await expect(page.getByRole('textbox', { name: '收集内容' })).toBeVisible();
  expect(
    await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prefillCapture', text: '待确认的选区' })),
  ).toEqual({ applied: true });
  await page.getByRole('button', { name: '关闭收集', exact: true }).click();
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await page.getByRole('button', { name: '继续收集', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toHaveCount(0);
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await page.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
});

test('browser fallback and new article keep the compact editor and writing focus', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('/tool?mode=search');
  await expect(page.getByRole('button', { name: '插件文章', exact: true })).toBeVisible();
  await page.evaluate(() => {
    delete (window as unknown as { webkit?: unknown }).webkit;
  });
  await page.getByRole('button', { name: '插件文章', exact: true }).click();
  await expect(page).toHaveURL(/mode=editor.*documentId=/);
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '返回搜索', exact: true }).click();
  await page.getByRole('button', { name: '新建文章', exact: true }).click();
  const title = page.getByRole('textbox', { name: '页面标题' });
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
  await title.press('Enter');
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toBeFocused();
  expect(state.writes.filter(write => write.path === '/api/v1/documents')).toHaveLength(1);
  await expect(page.getByRole('navigation', { name: '页面列表' })).toHaveCount(0);
});

test('quit preparation freezes an existing modal and resume invalidates a late guard result', async ({ page }) => {
  await fixture(page);
  let release!: () => void;
  let started!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const entered = new Promise<void>(resolve => {
    started = resolve;
  });
  await page.route('**/api/v1/documents/*/versions', async route => {
    if (route.request().method() === 'POST') {
      started();
      await held;
    }
    await route.fallback();
  });
  await page.goto(`/tool?mode=editor&documentId=${id}`);
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
  await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prefillCapture', text: '待确认' }));
  const input = page.locator('#capture-input');
  await expect(input).toBeFocused();
  await page.getByRole('button', { name: '追加到收集内容' }).click();
  await input.fill('');
  const closing = page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prepareClose', lock: true }));
  await entered;
  expect(await input.evaluate(element => element.closest('dialog')!.inert)).toBe(true);
  await expect(input.click({ timeout: 500 })).rejects.toThrow();
  await expect(input).toHaveValue('');
  await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'resumeInteraction' }));
  expect(await input.evaluate(element => element.closest('dialog')!.inert)).toBe(false);
  release();
  expect(await closing).toEqual({ canClose: false });
  expect(await page.locator('html').getAttribute('inert')).toBeNull();
  await input.fill('继续收集');
  await expect(input).toHaveValue('继续收集');
});

test('offline save feedback states that the local draft is durable', async ({ page }) => {
  await fixture(page);
  await page.route(`**/api/v1/documents/${id}`, route =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 503, json: { detail: 'fixture offline' } })
      : route.fallback(),
  );
  await page.goto(`/tool?mode=editor&documentId=${id}`);
  const title = page.getByRole('textbox', { name: '页面标题' });
  await expect(title).toBeEnabled();
  await title.fill('离线草稿');
  await expect(page.getByRole('status').filter({ hasText: '修改已保存在本机，暂未同步到服务器。' })).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`compact search and editor use ${scheme} appearance`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await fixture(page);
    await page.goto('/tool?mode=search');
    await expect(page.getByRole('button', { name: '插件文章', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await page.screenshot({ path: testInfo.outputPath(`compact-search-${scheme}.png`) });
    await page.getByRole('button', { name: '插件文章', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('插件文章');
    const editor = page.getByRole('textbox', { name: '正文编辑器' });
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await editor.click();
    await expect(page.getByRole('group', { name: '编辑工具栏' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`compact-editor-${scheme}.png`) });
    expect(await page.evaluate(() => (window as unknown as { toolMessages: unknown[] }).toolMessages)).toContainEqual({
      type: 'appearance',
      scheme,
    });
  });
}

test('same-window article links and back navigation preserve an unprotected draft when departure is vetoed', async ({
  page,
}) => {
  await fixture(page, true, true);
  await page.goto(`/tool?mode=editor&documentId=${id}`);
  const title = page.getByRole('textbox', { name: '页面标题' });
  await expect(title).toBeEnabled();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'sessions' || this.name === 'drafts')
        throw new DOMException('Isolated draft write failure', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await title.fill('未持久化标题');
  await expect(page.getByRole('button', { name: '重试本地保存', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '另一篇文章', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '修改尚未安全保存' })).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`documentId=${id}`));
  await expect(title).toHaveValue('未持久化标题');
  await page.getByRole('button', { name: '返回搜索', exact: true }).click();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(title).toHaveValue('未持久化标题');
  expect(
    await page.evaluate(() =>
      (window as unknown as { toolMessages: { type: string }[] }).toolMessages.filter(m => m.type === 'openDocument'),
    ),
  ).toEqual([]);
  await page.getByRole('link', { name: '另一篇文章', exact: true }).click();
  await page.getByRole('button', { name: '仍然离开', exact: true }).click();
  await expect(page).toHaveURL(/documentId=33333333-3333-4333-8333-333333333333/);
  await expect(page.getByRole('dialog', { name: '修改尚未安全保存' })).toHaveCount(0);
});

test('pending native text can veto same-window result navigation before it joins a draft', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=search');
  await expect(page.getByRole('button', { name: /^插件文章/ })).toBeVisible();
  await page.evaluate(() => window.dontsToolPlugin!.request({ type: 'prefillCapture', text: '未确认文本' }));
  await page.getByRole('button', { name: '关闭收集', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('textbox', { name: '搜索文章' }).fill('正文');
  await expect(page.getByRole('textbox', { name: '搜索文章' })).toHaveValue('正文');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^插件文章/ }).click();
  await page.getByRole('button', { name: '继续收集', exact: true }).click();
  await expect(page).toHaveURL(/mode=search/);
  await page.getByRole('button', { name: /^插件文章/ }).click();
  await page.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('插件文章');
});

test('explicit new window uses a new compact browser tab without a native bridge', async ({ page }) => {
  await fixture(page);
  await page.goto('/tool?mode=search');
  await expect(page.getByRole('button', { name: '插件文章', exact: true })).toBeVisible();
  await page.evaluate(() => {
    delete (window as unknown as { webkit?: unknown }).webkit;
  });
  const popup = page.context().waitForEvent('page');
  await page.getByRole('button', { name: '在新窗口打开：插件文章' }).click();
  const opened = await popup;
  await expect(opened).toHaveURL(new RegExp(`/tool\\?mode=editor&documentId=${id}`));
  await expect(page).toHaveURL(/mode=search/);
  await opened.close();
});
