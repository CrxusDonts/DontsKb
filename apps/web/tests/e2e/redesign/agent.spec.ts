import type { BackendComponents } from '@dontskb/api-client';
import { expect, type Page, test } from '@playwright/test';
import { deferred } from '../../support/deferred';

const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
const firstId = '05020000-0000-4000-8000-000000000001';
const secondId = '05020000-0000-4000-8000-000000000002';
const newId = '05020000-0000-4000-8000-000000000003';
const title = '09-04 选区验证';
const documentId = '09040000-0000-4000-8000-000000000001';
const ownerId = '09040000-0000-4000-8000-000000000002';
const unexpectedApi: string[] = [];
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

// 所有 API 请求都由测试拦截；未知请求直接中止，不会访问本地 Java 服务。
test.beforeEach(async ({ page, baseURL }) => {
  unexpectedApi.length = 0;
  await page.addInitScript(
    ({ origin, ownerId }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: 'scripted-agent-fixture',
          expiresAt: '2099-01-01T00:00:00Z',
          sessionId: 'scripted-session',
          user: { id: ownerId, username: 'fixture' },
        }),
      );
    },
    { origin: new URL(baseURL!).origin, ownerId },
  );
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path === '/api/v1/auth/me') return json({ id: ownerId, username: 'fixture' });
    if (path === '/api/v1/settings/preferences')
      return json({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
    if (path === '/api/v1/document-tree') return json([{ id: documentId, title, parentId: null, position: 0 }]);
    if (path === '/api/v1/workspace/activity')
      return json({
        from: '2026-11-01',
        to: '2026-11-30',
        editedPages: 0,
        newCaptures: 0,
        activeDays: 0,
        activeConversations: 0,
        modelRequests: 0,
        knownTokens: 0,
        unknownRequests: 0,
        topModel: null,
        days: [],
      });
    if (path === '/api/v1/navigation') return json({ favorites: [], recent: [] });
    if (path === `/api/v1/documents/${documentId}`)
      return json({
        id: documentId,
        ownerId,
        title,
        revision: 1,
        createdAt: '2026-11-11T00:00:00Z',
        updatedAt: '2026-11-11T00:00:00Z',
        content: {
          schemaVersion: 4,
          editor: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: 'selection-block' },
                content: [{ type: 'text', text: '这是需要交给 Agent 的选区正文。' }],
              },
            ],
          },
        },
      });
    if (path.endsWith('/backlinks') || path.endsWith('/tags')) return json([]);
    if (path.endsWith('/visit')) return json(null);
    if (path === '/api/v1/captures') return json({ items: [], nextCursor: null });
    if (path === '/api/v1/captures/tags') return json({ items: [] });
    if (path === '/api/v1/captures/stats') return json({ total: 0, pinned: 0, archived: 0, trashed: 0 });
    if (/\/conversations\/[^/]+\/schedules$/.test(path)) return json([]);
    if (path === '/api/v1/agent/memory-settings') return json({ enabled: false, revision: 1 });
    if (path === '/api/v1/agent/approval-settings')
      return json({ defaultMode: 'default', revision: 0, updatedAt: null });
    if (
      path === '/api/v1/agent/memories' ||
      path === '/api/v1/agent/connections' ||
      path === '/api/v1/agent/connection-options' ||
      path === '/api/v1/agent/skills'
    )
      return json([]);
    unexpectedApi.push(`${route.request().method()} ${path}`);
    return route.abort();
  });
});
test.afterEach(() => expect(unexpectedApi, 'All API calls must be scripted; no Java backend is used').toEqual([]));

async function fixture(page: Page, running = false, olderConversations = 0) {
  const now = new Date().toISOString();
  const conversation = (id: string, name: string) => ({
    id,
    title: name,
    sequence: 0,
    attention: [],
    createdAt: now,
    updatedAt: now,
  });
  const olderDate = new Date(Date.now() - 14 * 86400_000).toISOString();
  const conversations = [
    conversation(firstId, '05-02 整理阅读笔记'),
    conversation(secondId, '05-02 最近对话'),
    ...Array.from({ length: olderConversations }, (_, index) => ({
      ...conversation(`05020000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`, `历史会话 ${index + 1}`),
      updatedAt: olderDate,
    })),
  ];
  const task = (id: string) => ({
    id: 'task-' + id,
    conversationId: id,
    goal: '请整理阅读笔记的主要观点。',
    goalRevision: 1,
    status: running ? 'running' : 'completed',
    modelId: 'fixture',
    plan: '',

    answer:
      '阅读笔记可以围绕问题、依据与后续行动展开。\n\n先记录自己的问题，再整理原文依据，最后写下接下来想尝试的做法。',
    toolCalls: 2,
    modelRequests: 3,
    activeMillis: 63000,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  });
  const submissions: Record<string, unknown>[] = [];
  const steers: Record<string, unknown>[] = [];
  let stops = 0;
  let creates = 0;
  await page.route('**/api/v1/agent/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/execution-items')) return json({ items: [] });
    if (path.endsWith('/model-providers'))
      return json({
        revision: 1,
        items: [
          {
            id: 'provider-a',
            name: '测试服务商',
            apiStyle: 'responses',
            baseUrl: 'https://example.test/v1',
            hasApiKey: true,
            revision: 1,
            useProxy: false,
            archived: false,
          },
        ],
      });
    if (path.endsWith('/model-profiles'))
      return json({
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'fixture',
        items: [
          {
            id: 'fixture',
            name: '测试绑定模型',
            revision: 1,
            configurationVersionId: '1',
            providerId: 'provider-a',
            modelName: 'fixture',
            enabled: true,
            archived: false,
            reasoningSummary: false,
            options: { maxOutputTokens: 16384, requestTimeoutSeconds: 180 },
            supportedEfforts: [],
          },
        ],
        nextCursor: null,
      });
    if (/\/conversations\/[^/]+\/model$/.test(path))
      return json({
        revision: 1,
        selection: {
          source: 'personal',
          profileId: 'fixture',
          expectedRevision: 1,
          expectedModelVersion: '1',
          catalogRevision: 1,
        },
      });
    if (path.endsWith('/conversations')) {
      if (request.method() === 'POST') {
        creates++;
        const created = conversation(newId, '新对话');
        conversations.unshift(created);
        return json(created);
      }
      return json(conversations);
    }
    if (path.endsWith('/snapshot')) {
      const id = path.split('/').at(-2)!;
      const current = task(id);
      return json({
        conversation: conversations.find(c => c.id === id),
        messages: [],
        tasks: id === newId ? [] : [current],
        references: [],
        sequence: 0,
      });
    }
    if (path.endsWith('/events')) {
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    if (path.endsWith('/messages') && request.method() === 'POST') {
      const id = path.split('/').at(-2)!;
      const body = request.postDataJSON() as Record<string, unknown>;
      if (body.action === 'steer') {
        steers.push(body);
      } else {
        submissions.push(body);
      }
      const createdTask = task(id);
      return json({
        resolution: body.action === 'steer' ? 'task_steered' : 'task_created',
        userMessage: {
          id: 'msg-user-1',
          conversationId: id,
          role: 'user',
          kind: 'user_input',
          content: String(body.content ?? ''),
          action: body.action ?? 'auto',
          linkedTaskId: createdTask.id,
          targetTaskId: body.targetTaskId ?? null,
          targetGoalRevision: body.expectedGoalRevision ?? null,
          references: [],
          usage: null,
          createdAt: now,
        },
        assistantMessage: null,
        task: createdTask,
        sequence: 1,
      });
    }
    if (path.endsWith('/context-documents')) return json([{ id: documentId, title, snippet: '已保存页面正文' }]);
    if (path.endsWith('/cancel')) {
      stops++;
      return json(task(firstId));
    }
    return route.fallback();
  });
  return { submissions, steers, stops: () => stops, creates: () => creates, task, conversations };
}

async function captureScenes(page: Page, scene: string, ready?: () => Promise<void>) {
  for (const [width, theme] of [
    [1280, 'light'],
    [1280, 'dark'],
    [375, 'light'],
  ] as const) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    if (scene === 'panel-proposal') {
      if (width === 375)
        await expect(page.getByRole('dialog').getByRole('region', { name: 'Agent 面板' })).toBeVisible();
      else await expect(page.getByRole('complementary', { name: 'Agent', exact: true })).toBeVisible();
    }
    if (ready) await expect(ready).toPass();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ animations: 'disabled', path: `${shots}/agent-${scene}-${width}-${theme}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function agentPage(page: Page, id = firstId) {
  await page.goto('/agent?c=' + id);
  await expect(
    page.getByRole('heading', { name: id === firstId ? '05-02 整理阅读笔记' : '05-02 最近对话', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
}

test('URL selection, unified events, usage, history, and kind-free submission', async ({ page }) => {
  const { submissions } = await fixture(page);
  await agentPage(page, secondId);
  await agentPage(page);
  const stepsTrigger = page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first();
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
  await stepsTrigger.click();
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText(/已判断为/)).toHaveCount(0);
  await stepsTrigger.click();
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('combobox', { name: '任务类型' })).toHaveCount(0);
  await page.getByRole('button', { name: '会话用量' }).click();
  await expect(page.getByText('模型请求 3 次', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('工具调用 2 次', { exact: true })).toBeVisible();
  await expect(page.getByText('用时 01:03', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('浏览器中的未发送草稿');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(submissions).toHaveLength(0);
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({ content: '浏览器中的未发送草稿', action: 'auto' });
  expect(submissions[0]).not.toHaveProperty('kind');
  await page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: '05-02 最近对话' }).click();
  await expect(page).toHaveURL(new RegExp('c=' + secondId));
  await page.goBack();
  await expect(page.getByRole('heading', { name: '05-02 整理阅读笔记', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: 'Agent' }).click();
  await expect(page.getByRole('heading', { name: 'Agent 首页' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Agent 首页' })).toBeVisible();
});

test('full page screenshots at desktop, dark, and mobile sizes', async ({ page }) => {
  await fixture(page);
  await agentPage(page);
  await expect(page.getByText(/已判断为/)).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-page-1280-light.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-page-1280-dark.png` });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(
      async () =>
        (
          await page
            .locator('header')
            .filter({ has: page.getByRole('heading', { name: '05-02 整理阅读笔记', exact: true }) })
            .boundingBox()
        )?.y,
    )
    .toBe(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-page-375-light.png` });
});

test('phone Agent history can browse old conversations and keeps new chat local until send', async ({ page }) => {
  const { creates, submissions } = await fixture(page, false, 32);
  await page.setViewportSize({ width: 390, height: 720 });
  await agentPage(page);
  const open = page.getByRole('button', { name: '会话历史', exact: true });
  const history = page.getByRole('dialog', { name: '会话历史' });
  await open.click();
  const list = history.getByRole('navigation', { name: 'Agent 会话' });
  await expect(list).toBeVisible();
  expect((await list.boundingBox())?.height).toBeGreaterThan(520);
  await list.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  const older = list.getByRole('button', { name: '历史会话 31', exact: true });
  await expect(older).toBeInViewport();
  await older.click();
  await expect(history).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '历史会话 31' })).toBeVisible();

  await open.click();
  await history.getByRole('button', { name: '新对话' }).click();
  await expect(history).toHaveCount(0);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('窄屏草稿');
  await open.click();
  await history.getByRole('searchbox', { name: '搜索会话' }).fill('阅读笔记');
  await history.getByRole('button', { name: '05-02 整理阅读笔记' }).click();
  await expect(page.getByRole('heading', { name: '05-02 整理阅读笔记' })).toBeVisible();
  await open.click();
  await history.getByRole('button', { name: '新对话' }).click();
  await expect(input).toHaveValue('窄屏草稿');
  expect(creates()).toBe(0);
  await input.press('Enter');
  await expect.poll(creates).toBe(1);
  await expect.poll(() => submissions[0]?.content).toBe('窄屏草稿');
});

test('renames a selected conversation, retains failed input and persists the title on reload', async ({ page }) => {
  const { conversations } = await fixture(page);
  const selected = conversations.find(item => item.id === firstId)!;
  const attempts: unknown[] = [];
  await page.route(`**/api/v1/agent/conversations/${firstId}/title`, async route => {
    expect(route.request().method()).toBe('PUT');
    const input = route.request().postDataJSON();
    attempts.push(input);
    if (attempts.length === 1) return route.abort();
    selected.title = input.title;
    selected.updatedAt = new Date().toISOString();
    return route.fulfill({ json: { code: 'success', desc: '', data: selected } });
  });
  await agentPage(page, secondId);
  const history = page.getByRole('navigation', { name: 'Agent 会话' });
  await history.getByRole('searchbox', { name: '搜索会话' }).fill('阅读笔记');
  await history.getByRole('button', { name: '05-02 整理阅读笔记' }).click();
  const rename = page.getByRole('button', { name: '重命名对话' });
  const dialog = page.getByRole('dialog', { name: '重命名对话' });
  const input = dialog.getByRole('textbox', { name: '对话标题' });
  const save = dialog.getByRole('button', { name: '保存' });
  await rename.click();
  await expect(input).toHaveValue('05-02 整理阅读笔记');
  await input.fill('临时标题');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(rename).toBeFocused();
  expect(attempts).toEqual([]);

  await rename.click();
  await expect(input).toHaveValue('05-02 整理阅读笔记');
  await input.fill('　 ');
  await expect(save).toBeDisabled();
  await input.fill('🐈'.repeat(81));
  await expect(save).toBeDisabled();
  const updated = '阅读笔记' + '🐈'.repeat(76);
  await input.fill(`  ${updated}  `);
  expect(
    await input.evaluate(element =>
      element.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }),
      ),
    ),
  ).toBe(false);
  expect(attempts).toEqual([]);
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('未能保存');
  await expect(input).toHaveValue(`  ${updated}  `);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(attempts).toEqual([{ title: updated }, { title: updated }]);
  await expect(page.getByRole('heading', { name: updated, exact: true })).toBeVisible();
  await expect(history.getByRole('button', { name: updated, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: updated, exact: true })).toBeVisible();
});

test('rename keeps the button in place while loading and allows a retry after failure', async ({ page }) => {
  const { conversations } = await fixture(page);
  const firstSave = deferred<void>();
  const retry = deferred<void>();
  let attempts = 0;
  await page.route(`**/api/v1/agent/conversations/${firstId}/title`, async route => {
    attempts++;
    if (attempts === 1) {
      await firstSave.promise;
      return route.abort();
    }
    await retry.promise;
    const selected = conversations[0]!;
    selected.title = route.request().postDataJSON().title;
    return route.fulfill({ json: { code: 'success', desc: '', data: selected } });
  });
  try {
    await agentPage(page);
    await page.getByRole('button', { name: '重命名对话' }).click();
    const dialog = page.getByRole('dialog', { name: '重命名对话' });
    const title = dialog.getByRole('textbox', { name: '对话标题' });
    await title.fill('阅读笔记 · 待整理');
    const save = dialog.getByRole('button', { name: '保存', exact: true });
    const layoutBox = (button: HTMLButtonElement) => [
      button.offsetLeft,
      button.offsetTop,
      button.offsetWidth,
      button.offsetHeight,
    ];
    const bounds = await save.evaluate(layoutBox);
    await save.click();
    const pending = dialog.getByRole('button', { name: /正在保存/ });
    const spinner = pending.locator('[data-slot="spinner"]');
    await expect(pending).toHaveAttribute('aria-busy', 'true');
    await expect(pending).toBeDisabled();
    await expect(spinner).toBeVisible();
    await expect(spinner).toHaveAttribute('aria-hidden', 'true');
    expect(await pending.evaluate(layoutBox)).toEqual(bounds);
    const transform = await spinner.evaluate(el => getComputedStyle(el).transform);
    await expect.poll(() => spinner.evaluate(el => getComputedStyle(el).transform)).not.toBe(transform);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(spinner).toHaveCSS('animation-name', 'none');
    await expect(spinner).toBeVisible();
    firstSave.resolve();
    await expect(dialog.getByRole('alert')).toContainText('未能保存');
    await expect(title).toHaveValue('阅读笔记 · 待整理');
    await save.click();
    await expect(spinner).toBeVisible();
    retry.resolve();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '阅读笔记 · 待整理' })).toBeVisible();
    expect(attempts).toBe(2);
  } finally {
    firstSave.resolve();
    retry.resolve();
  }
});

test('enables rename after the first send from a narrow Agent panel', async ({ page }) => {
  const { conversations, submissions } = await fixture(page);
  await page.route(`**/api/v1/agent/conversations/${newId}/title`, async route => {
    const created = conversations.find(item => item.id === newId)!;
    created.title = route.request().postDataJSON().title;
    created.updatedAt = new Date().toISOString();
    return route.fulfill({ json: { code: 'success', desc: '', data: created } });
  });
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /早上好|下午好|晚上好/ })).toBeVisible();
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  const rename = panel.getByRole('button', { name: '重命名对话' });
  await expect(rename).toHaveCount(0);
  const composer = panel.getByRole('textbox', { name: '给 Agent 发送消息' });
  await composer.fill('刚创建的会话');
  await composer.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  await rename.click();
  const dialog = page.getByRole('dialog', { name: '重命名对话' });
  const renamedTitle = '新的会话名称' + '很长的标题'.repeat(10);
  await dialog.getByRole('textbox', { name: '对话标题' }).fill(renamedTitle);
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole('button', { name: `${renamedTitle}，会话历史` })).toBeVisible();
  const expand = panel.getByRole('button', { name: '展开为完整页' });
  await expect(expand).toBeInViewport();
  await expect(panel.evaluate(element => element.scrollWidth === element.clientWidth)).resolves.toBe(true);
  await expand.click();
  await expect(page.getByRole('heading', { name: renamedTitle, exact: true })).toBeVisible();
});

test('keeps an in-flight rename scoped to its original conversation after history navigation', async ({ page }) => {
  const { conversations } = await fixture(page);
  const selected = conversations.find(item => item.id === firstId)!;
  let allowResponse!: () => void;
  const responseGate = new Promise<void>(resolve => {
    allowResponse = resolve;
  });
  await page.route(`**/api/v1/agent/conversations/${firstId}/title`, async route => {
    await responseGate;
    selected.title = route.request().postDataJSON().title;
    selected.updatedAt = new Date().toISOString();
    return route.fulfill({ json: { code: 'success', desc: '', data: selected } });
  });
  try {
    await agentPage(page, secondId);
    const history = page.getByRole('navigation', { name: 'Agent 会话' });
    await history.getByRole('button', { name: '05-02 整理阅读笔记' }).click();
    await page.getByRole('button', { name: '重命名对话' }).click();
    const dialog = page.getByRole('dialog', { name: '重命名对话' });
    await dialog.getByRole('textbox', { name: '对话标题' }).fill('改名后的阅读笔记');
    await dialog.getByRole('button', { name: '保存' }).click();
    await expect(dialog.getByRole('button', { name: '正在保存…' })).toBeDisabled();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '05-02 最近对话' })).toBeVisible();
    allowResponse();
    await expect(history.getByRole('button', { name: '改名后的阅读笔记' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '05-02 最近对话' })).toBeVisible();
  } finally {
    allowResponse();
  }
});

test('a conversation-list request started before a rename cannot restore the old title', async ({ page }) => {
  const { conversations } = await fixture(page);
  const selected = conversations.find(item => item.id === firstId)!;
  const staleList = conversations.map(item => ({ ...item }));
  let allowStaleList!: () => void;
  const listGate = new Promise<void>(resolve => {
    allowStaleList = resolve;
  });
  let reads = 0;
  await page.route('**/api/v1/agent/conversations', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const stale = ++reads === 1;
    if (stale) await listGate;
    await route.fulfill({ json: { code: 'success', desc: '', data: stale ? staleList : conversations } });
  });
  await page.route(`**/api/v1/agent/conversations/${firstId}/title`, async route => {
    selected.title = route.request().postDataJSON().title;
    selected.updatedAt = new Date().toISOString();
    return route.fulfill({ json: { code: 'success', desc: '', data: selected } });
  });
  try {
    await agentPage(page);
    await expect.poll(() => reads).toBe(1);
    await page.getByRole('button', { name: '重命名对话' }).click();
    const dialog = page.getByRole('dialog', { name: '重命名对话' });
    await dialog.getByRole('textbox', { name: '对话标题' }).fill('重命名期间刷新');
    await dialog.getByRole('button', { name: '保存' }).click();
    await expect.poll(() => reads).toBeGreaterThan(1);
    allowStaleList();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '重命名期间刷新' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: '重命名期间刷新' }),
    ).toBeVisible();
  } finally {
    allowStaleList();
  }
});

test('phone context Agent opens complete searchable history and returns to the same panel', async ({ page }) => {
  await fixture(page, false, 32);
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /早上好|下午好|晚上好/ })).toBeVisible();
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await expect(panel).toBeVisible();
  const trigger = panel.getByRole('button', { name: /会话历史$/ });
  const history = page.getByRole('dialog', { name: '会话历史' });
  await trigger.click();
  await expect(history.getByRole('button', { name: '历史会话 31', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await history.getByRole('searchbox', { name: '搜索会话' }).fill('历史会话 31');
  await history.getByRole('button', { name: '历史会话 31', exact: true }).click();
  await expect(history).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveText('历史会话 31');
});

for (const surface of ['完整页', '面板'] as const) {
  test(`首次发送在${surface}立即反馈并保留后续输入`, async ({ page }) => {
    const { task } = await fixture(page);
    const now = new Date().toISOString();
    const conversation = { id: newId, title: '首次消息', sequence: 0, createdAt: now, updatedAt: now };
    const goal = '第一条消息立即显示';
    const nextDraft = '独立的下一段输入';
    function gate() {
      let release!: () => void;
      const pending = new Promise<void>(resolve => {
        release = resolve;
      });
      return { pending, release };
    }
    const creating = gate();
    const acknowledging = gate();
    const reading = gate();
    let createRequests = 0;
    let snapshotRequests = 0;
    const submitted: Array<{ operationId: string; content: string }> = [];
    await page.route('**/api/v1/agent/conversations', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      createRequests++;
      await creating.pending;
      return route.fulfill({ json: { code: 'success', desc: '', data: conversation } });
    });
    await page.route(`**/api/v1/agent/conversations/${newId}/messages`, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const input = route.request().postDataJSON();
      submitted.push(input);
      await acknowledging.pending;
      if (surface === '面板' && submitted.length === 1) return route.abort();
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            resolution: 'task_created',
            userMessage: {
              id: 'first-submit-message',
              operationId: input.operationId,
              conversationId: newId,
              role: 'user',
              kind: 'user_input',
              action: 'new_task',
              content: input.content,
              linkedTaskId: 'first-submit-task',
              references: [],
              createdAt: now,
            },
            assistantMessage: null,
            task: {
              ...task(newId),
              id: 'first-submit-task',
              goal: input.content,
              status: 'queued',
              triggerMessageId: 'first-submit-message',
              canManageQueuedTask: true,
            },
            sequence: 1,
          },
        },
      });
    });
    await page.route(`**/api/v1/agent/conversations/${newId}/snapshot`, async route => {
      snapshotRequests++;
      await reading.pending;
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: { conversation, sequence: 0, messages: [], references: [], tasks: [] },
        },
      });
    });

    await page.goto(surface === '完整页' ? '/agent?view=new' : '/');
    if (surface === '面板') {
      await expect(page.getByRole('heading', { name: /早上好|下午好|晚上好/ })).toBeVisible();
      await page.keyboard.press('Meta+j');
    }
    const agent = page.getByRole('region', { name: `Agent ${surface}` });
    const input = agent.getByRole('textbox', { name: '给 Agent 发送消息' });
    const log = agent.getByRole('log', { name: 'Agent 对话' });
    await expect(input).toBeVisible();
    if (surface === '完整页') await expect(agent.getByRole('heading', { name: '新对话' })).toBeVisible();
    await input.fill(goal);
    const composer = await input.elementHandle();
    const position = (await input.boundingBox())!.y;
    if (surface === '完整页') await agent.getByRole('button', { name: '发送', exact: true }).click();
    else await input.press('Enter');

    await expect(log.getByText(goal, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(log.getByRole('status').getByText('发送中…')).toBeAttached();
    await expect(input).toHaveValue('');
    expect(createRequests).toBe(1);
    expect(submitted).toHaveLength(0);
    expect((await input.boundingBox())!.y).toBeCloseTo(position, 0);
    expect(await input.evaluate((element, previous) => element === previous, composer!)).toBe(true);
    await expect(input).toBeFocused();
    await input.fill(nextDraft);
    await input.press('ArrowLeft');
    const getCaret = () => input.evaluate(el => (el as HTMLTextAreaElement).selectionStart);
    const caret = await getCaret();
    await input.press('Enter');
    expect(createRequests).toBe(1);
    await expect(input).toHaveValue(nextDraft);

    creating.release();
    await expect.poll(() => submitted.length).toBe(1);
    await expect.poll(() => snapshotRequests).toBe(1);
    expect(submitted[0]?.content).toBe(goal);
    await expect(log.getByText(goal, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(input).toHaveValue(nextDraft);

    expect(await getCaret()).toBe(caret);
    acknowledging.release();
    if (surface === '面板') {
      await expect(log.getByText('发送结果未确认')).toBeVisible();
      await log.getByRole('button', { name: '核实并重试' }).click();
      await expect.poll(() => submitted.length).toBe(2);
      expect(submitted[1]).toEqual(submitted[0]);
      await input.focus();
    }
    await expect(log.getByRole('status').getByText('已发送')).toBeAttached();
    await expect(log.getByText(goal, { exact: true }).filter({ visible: true })).toHaveCount(1);
    reading.release();
    await expect(log.getByRole('article', { name: `任务：${goal}` })).toBeAttached();
    await expect(log.getByText(goal, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(input).toHaveValue(nextDraft);
    await expect(input).toBeFocused();
    expect(await input.evaluate(el => (el as HTMLTextAreaElement).selectionStart)).toBe(caret);
    expect(await input.evaluate((element, previous) => element === previous, composer!)).toBe(true);
    expect((await input.boundingBox())!.y).toBeCloseTo(position, 0);
    expect(createRequests).toBe(1);
    expect(submitted).toHaveLength(surface === '面板' ? 2 : 1);
    if (surface === '面板') {
      await agent.getByRole('button', { name: '新对话', exact: true }).click();
      await expect(input).toHaveValue('');
    }
  });
}

test('首次发送等待创建结果时切换会话，再重试会沿用原操作', async ({ page }) => {
  const { submissions } = await fixture(page);
  const now = new Date().toISOString();
  const conversation = { id: newId, title: '延迟创建的对话', sequence: 0, createdAt: now, updatedAt: now };
  const createBodies: unknown[] = [];
  let releaseCreate!: () => void;
  const gate = new Promise<void>(resolve => {
    releaseCreate = resolve;
  });
  await page.route('**/api/v1/agent/conversations', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    createBodies.push(route.request().postDataJSON());
    await gate;
    return route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: conversation,
      },
    });
  });
  await page.route(`**/api/v1/agent/conversations/${newId}/snapshot`, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: { conversation, sequence: 0, messages: [], references: [], tasks: [] },
      },
    }),
  );
  await agentPage(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const history = page.getByRole('navigation', { name: 'Agent 会话' });
  await input.fill('已有会话的草稿');
  await history.getByRole('button', { name: '新对话', exact: true }).click();
  await input.fill('待重试的首条消息');
  await input.press('Enter');
  await expect.poll(() => createBodies.length).toBe(1);
  await input.fill('新对话的后续草稿');
  await history.getByRole('button', { name: '05-02 整理阅读笔记', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('c=' + firstId));
  await expect(input).toHaveValue('已有会话的草稿');

  releaseCreate();
  await history.getByRole('button', { name: '新对话', exact: true }).click();
  await expect(input).toHaveValue('新对话的后续草稿');
  expect(submissions).toHaveLength(0);
  await page.getByRole('button', { name: '核实并重试', exact: true }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(createBodies).toHaveLength(2);
  expect(createBodies[1]).toEqual(createBodies[0]);
  expect(submissions[0]).toMatchObject({ content: '待重试的首条消息' });
  await expect(page).toHaveURL(new RegExp('c=' + newId));
  await expect(input).toHaveValue('新对话的后续草稿');
});

test('global panel opens on home and inbox, shares drafts when expanded, and excludes settings', async ({ page }) => {
  await fixture(page);
  await agentPage(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('共享会话草稿');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /早上好|下午好|晚上好/ })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('textbox')).toHaveValue('共享会话草稿');
  await expect
    .poll(async () => (await page.getByRole('complementary', { name: 'Agent', exact: true }).boundingBox())?.width)
    .toBeCloseTo(340, 0);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-panel-1280-light.png` });
  await panel.getByRole('button', { name: '展开为完整页' }).click();
  await expect(page).toHaveURL(new RegExp('c=' + firstId));
  await expect(page.getByRole('textbox')).toHaveValue('共享会话草稿');
  await page.keyboard.press('Meta+j');
  await expect(panel).toBeVisible();
  await panel
    .getByRole('textbox')
    .dispatchEvent('keydown', { key: 'j', metaKey: true, isComposing: true, keyCode: 229, bubbles: true });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: '展开为完整页' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('c=' + firstId));
  await page.goto('/captures');
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '快速收集' })).toBeVisible();
  await page.keyboard.press('Meta+j');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Meta+j');
  await expect(panel).toHaveCount(0);
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: '账户与设置' })).toBeVisible();
  await page.keyboard.press('Meta+j');
  await expect(panel).toHaveCount(0);
});

test('selected editor text becomes durable chips and quoted goal; composing Escape keeps the narrow panel', async ({
  page,
}) => {
  const { creates, submissions } = await fixture(page);
  await agentPage(page);
  await page.goto('/documents/' + documentId);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).evaluate(editor => {
    editor.focus();
    const text = editor.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 12);
    const selected = window.getSelection()!;
    selected.removeAllRanges();
    selected.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByRole('toolbar', { name: '文字格式' }).getByRole('button', { name: '问 Agent', exact: true }).click();
  await page.getByRole('menuitem', { name: '在右侧对话自由提问' }).click();
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await expect(panel.getByRole('button', { name: '移除选区' })).toBeVisible();
  await expect(panel.getByRole('textbox')).toHaveValue('');
  await expect(panel.getByRole('textbox')).toBeFocused();
  await expect(panel.getByRole('button', { name: /05-02 整理阅读笔记/ })).toBeVisible();
  expect(creates()).toBe(0);
  await page.keyboard.press('Meta+j');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('Meta+j');
  await expect(panel.getByText('选区 · 这是需要交给 Agent', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Agent 面板' })).toBeVisible();
  await expect(panel.getByRole('button', { name: '移除选区' })).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭', exact: true })).toHaveCount(0);
  const input = panel.getByRole('textbox');
  await input.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229, bubbles: true });
  await expect(panel).toBeVisible();
  await input.fill('解释选区');
  await expect(input).toHaveValue('解释选区');
  await expect(panel.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-selection-375-light.png` });
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    content: '> 这是需要交给 Agent\n\n解释选区',
    contextRefs: [{ refType: 'document', documentId, revision: 1 }],
  });
  await input.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('composer searches saved pages and inbox cards with Command, restores drafts, and limits input to eight lines', async ({
  page,
}) => {
  const { submissions } = await fixture(page);
  await page.route('**/api/v1/captures?*', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          items: [
            {
              id: '05030000-0000-4000-8000-000000000001',
              kind: 'note',
              rawText: '待整理的卡片材料',
              sourceUrl: null,
              sourceHostname: null,
              title: null,
              displayTitle: '05-03 收集卡片',
              pinned: false,
              archived: false,
              revision: 1,
              assets: [],
              tags: [],
              snapshot: null,
              enrichment: null,
              entryCount: 0,
              latestEntry: null,
              trashedAt: null,
              createdAt: '2026-09-01T00:00:00Z',
              updatedAt: '2026-09-01T00:00:00Z',
            },
          ],
          nextCursor: null,
        },
      },
    }),
  );
  await agentPage(page);
  await page.getByRole('button', { name: '添加附件' }).click();
  await page.getByRole('menuitem', { name: '添加页面', exact: true }).click();
  const search = page.getByRole('combobox', { name: '搜索页面' });
  await expect(search).toBeFocused();
  await search.fill('05-03');
  await search.dispatchEvent('compositionstart');
  await search.press('Escape');
  await expect(page.getByRole('dialog', { name: '添加页面' })).toBeVisible();
  await search.dispatchEvent('compositionend');
  await page.getByRole('option', { name: new RegExp(title) }).click();
  await expect(page.getByRole('textbox')).toBeFocused();
  await page.getByRole('button', { name: '添加附件' }).click();
  await page.getByRole('menuitem', { name: '添加收集卡片' }).click();
  await page.getByRole('combobox', { name: '搜索收集卡片' }).fill('05-03');
  await page.getByRole('option', { name: /05-03 收集卡片/ }).click();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill(Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join('\n'));
  expect(await input.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight <= 184)).toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: '移除卡片 05-03 收集卡片' })).toBeVisible();
  await expect(page.getByRole('button', { name: `移除上下文 ${title}` })).toBeVisible();
  await input.fill('整理附件');
  await input.press('Shift+Enter');
  expect(submissions).toHaveLength(0);
  await input.fill('整理附件');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({
    content: '整理附件',
    contextRefs: [
      { refType: 'document', documentId, revision: 0 },
      { refType: 'capture', captureId: '05030000-0000-4000-8000-000000000001', revision: 0 },
    ],
  });
});

test('running composer queues, sends a one-off supplement, and stops', async ({ page }) => {
  const { submissions, steers, stops } = await fixture(page, true);
  await agentPage(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('先排队');
  await input.press('Meta+Enter');
  await expect(input).toHaveValue('先排队');
  expect(submissions).toHaveLength(0);
  await page.getByRole('button', { name: '排队为新任务', exact: true }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({ action: 'new_task', content: '先排队' });
  await input.fill('缩小范围');
  await page.getByRole('button', { name: '补充到当前任务' }).click();
  await expect.poll(() => steers.length).toBe(1);
  expect(steers[0]).toMatchObject({
    action: 'steer',
    targetTaskId: 'task-' + firstId,
    expectedGoalRevision: 1,
    content: '缩小范围',
  });
  await expect(input).toHaveValue('');
  await page.reload();
  await expect(page.getByRole('button', { name: '停止', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '补充到当前任务' })).toHaveCount(0);
  await input.fill('请优先检查来源');
  await expect(page.getByRole('button', { name: '排队为新任务', exact: true })).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await page.screenshot({ animations: 'disabled', path: `${shots}/agent-composer-1280-${theme}.png` });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(input).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-composer-375-light.png` });
  await input.locator('xpath=ancestor::form').getByRole('button', { name: '停止', exact: true }).click();
  await expect.poll(stops).toBe(1);
});

test('opening answer sources holds the reading position until the user scrolls again', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v1/agent/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: { id: firstId, title: '资料', sequence: 0 },
          messages: [],
          references: [],
          sequence: 0,
          tasks: [
            {
              id: 'task-sources',
              conversationId: firstId,
              goal: '研究这些资料',
              status: 'completed',
              goalRevision: 1,
              answer: Array.from({ length: 32 }, (_, i) => `阅读笔记第 ${i + 1} 段。`).join('\n\n'),
              createdAt: new Date().toISOString(),
              toolCalls: 0,
              activeMillis: 0,
              proposals: [],
              deliveries: [],
              materials: [],
              usedSources: Array.from({ length: 25 }, (_, i) => ({
                sourceTaskId: 'task-sources',
                material: {
                  id: `source-${i}`,
                  title: `访谈记录 ${i}`,
                  documentId,
                  revision: 1,
                  sha256: 'fixture',
                  characters: 100,
                  readCharacters: 100,
                  byteSize: 100,
                },
              })),
            },
          ],
        },
      },
    }),
  );
  await page.goto('/agent?c=' + firstId);
  const log = page.getByRole('log', { name: 'Agent 对话' });
  const trigger = log.getByRole('button', { name: /本回答引用了 25 份来源/ });
  await expect(trigger).toBeInViewport();
  await expect.poll(() => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(2);
  const top = () => trigger.evaluate(el => el.getBoundingClientRect().top);
  // Measure the reading position at activation, after the initial message entrance has settled.
  await trigger.click({ trial: true });
  const before = await top();
  await trigger.click();
  await expect(log.getByRole('button', { name: '来源 25：访谈记录 24' })).toBeAttached();
  await expect.poll(top).toBeCloseTo(before, 0);
  const latest = page.getByRole('button', { name: '回到最新' });
  await expect(latest).toBeVisible();
  await latest.click();
  await expect.poll(() => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(2);
});

test('05-04 messages: sources, queued inline edit, follow-latest, and responsive screenshots', async ({ page }) => {
  await fixture(page);
  const now = new Date().toISOString();
  const materials = [
    {
      id: 'source-a',
      title: '思考，快与慢',
      documentId,
      captureId: null,
      externalSource: null,
      revision: 2,
      sha256: 'fixture',
      characters: 60,
      readCharacters: 60,
      byteSize: 60,
    },
    {
      id: 'source-b',
      title: '摘录：锚定效应',
      documentId: null,
      captureId: 'fixture-capture',
      externalSource: null,
      revision: 1,
      sha256: 'fixture',
      characters: 40,
      readCharacters: 40,
      byteSize: 40,
    },
  ];
  const goal = '把锚定效应这一节补一个生活中的例子';
  let queuedGoal = '请继续整理';
  let revision = 1;
  const edits: Record<string, unknown>[] = [];
  const task = () => ({
    id: 'task-messages',
    conversationId: firstId,
    goal,
    goalRevision: revision,
    status: 'completed',
    modelId: 'fixture',
    plan: '',

    answer:
      '有两篇直接相关的笔记[1](dontskb-material:source-a)，另有一张收集卡片提到了砍价场景[2](dontskb-material:source-b)。\n\n建议先写下自己的估价，再对照对方的报价。\n\n- **独立估价**：在看到对方报价前先写下可接受区间。\n- **寻找反例**：刻意列出价格或条件偏低的理由。\n- **延后拍板**：给关键决策留出一段冷静核对的时间。\n\n```text\n先估价 → 再比较 → 做决定\n```',
    toolCalls: 3,
    modelRequests: 2,
    activeMillis: 41000,
    authorization: 1,
    materials,
    usedSources: materials.map(material => ({ sourceTaskId: 'task-messages', material })),
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  });
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '05-04 锚定效应资料', sequence: 0 },
        messages: [],
        references: [],
        sequence: 0,
        tasks: [
          task(),
          {
            ...task(),
            id: 'queued-message',
            status: 'queued',
            goal: queuedGoal,
            answer: '',
            materials: [],
            usedSources: [],
          },
        ],
      });
    if (path.includes('/materials/')) {
      const id = path.split('/').at(-1)!;
      return json({
        material: materials.find(m => m.id === id),
        offset: 0,
        text:
          id === 'source-a'
            ? '锚定效应会让最初接触到的数字影响后续判断。先做独立估价，可以减少这种影响。'
            : '在二手市场，先报价 500 元，再降到 300 元，容易让人忽略物品实际价值。',
      });
    }
    if (route.request().method() === 'PATCH') {
      edits.push(route.request().postDataJSON());
      queuedGoal = String(route.request().postDataJSON().instruction);
      revision++;
      return json({ ...task(), id: 'queued-message', status: 'queued', goal: queuedGoal });
    }
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const log = page.getByRole('log', { name: 'Agent 对话' });
  const sourcesToggle = log.getByRole('button', { name: /本回答引用了 2 份来源/ });
  await expect(sourcesToggle).toBeVisible();
  await sourcesToggle.click();
  const source = log.getByRole('button', { name: '来源 1：思考，快与慢' });
  await expect(source).toBeVisible();
  await expect(
    log.getByRole('region', { name: '来源' }).getByRole('button', { name: '来源 2：摘录：锚定效应' }),
  ).toBeVisible();
  await source.click();
  const materialDialog = page.getByRole('dialog', { name: '思考，快与慢' });
  await expect(materialDialog).toBeVisible();
  await expect(materialDialog).toContainText(/锚定效应会让/);
  await materialDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(source).toBeFocused();
  await log
    .getByRole('group', { name: '执行步骤' })
    .first()
    .locator('[data-slot="chain-of-thought-trigger"]')
    .first()
    .click();
  const details = log.getByRole('button', { name: '执行详情', exact: true }).first();
  await expect(
    log.getByRole('group', { name: '执行步骤' }).first().getByRole('button', { name: '执行详情', exact: true }),
  ).toBeVisible();
  await details.click();
  await expect(page.getByRole('dialog', { name: '任务详情' })).toBeVisible();
  await page.getByRole('dialog', { name: '任务详情' }).screenshot({ path: `${shots}/agent-task-details.png` });
  await page.keyboard.press('Escape');
  await expect(details).toBeFocused();
  const queued = log.locator('[data-row-key="queued-message"]');
  await queued.hover();
  await queued.getByRole('button', { name: '编辑消息' }).click();
  const edit = queued.getByRole('textbox', { name: '新的排队目标' });
  await expect(edit).toBeFocused();
  await edit.fill('只整理核心观点');
  await queued.getByRole('button', { name: '保存排队目标' }).click();
  await expect.poll(() => edits.length).toBe(1);
  expect(edits[0]).toMatchObject({ baseRevision: 1, instruction: '只整理核心观点' });
  await expect(edit).toBeHidden();
  await expect(queued.getByRole('button', { name: '编辑消息' })).toBeFocused();
  await expect(
    queued.locator('[data-from=task] [data-slot=message-content]').filter({ hasText: /^只整理核心观点$/ }),
  ).toBeVisible();
  await log.evaluate(el => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(page.getByRole('button', { name: '回到最新' })).toBeVisible();
  await page.getByRole('button', { name: '回到最新' }).click();
  await expect(page.getByRole('button', { name: '回到最新' })).toHaveCount(0);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await log.evaluate(el => {
      el.scrollTop = 0;
    });
    await page.screenshot({ animations: 'disabled', path: `${shots}/agent-messages-1280-${theme}.png` });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await log.evaluate(el => {
    el.scrollTop = 0;
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-messages-375-light.png` });
});

test('05-04 empty suggestions only fill drafts on the full page and current-document panel', async ({ page }) => {
  const { submissions } = await fixture(page);
  await page.route('**/api/v1/agent/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: { id: firstId, title: '05-04 新对话' },
          sequence: 0,
          messages: [],
          tasks: [],
          references: [],
        },
      },
    }),
  );
  await page.goto('/agent?c=' + firstId);
  await page.getByRole('button', { name: '整理收集箱', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('帮我整理收集箱里的卡片');
  expect(submissions).toHaveLength(0);
  await captureScenes(page, 'empty');
  await page.goto('/documents/' + documentId);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await panel.getByRole('textbox').fill('');
  await panel.getByRole('button', { name: '总结当前页面', exact: true }).click();
  await expect(panel.getByRole('textbox')).toHaveValue('总结这个页面');
  expect(submissions).toHaveLength(0);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-empty-panel-1280-light.png` });
});

test('05-04 running steps start open and only the composer stops execution', async ({ page }) => {
  const { stops } = await fixture(page, true);
  await agentPage(page);
  await expect(page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first()).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const steps = page.getByRole('group', { name: '执行步骤' }).first();
  await expect(steps.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
  await expect(steps.getByRole('button', { name: '执行详情', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveCount(1);

  const cursor = page.getByLabel('正在输出');
  await expect(cursor).toBeVisible();
  const paragraph = page.getByLabel('Agent 回答').locator('p').last();
  await expect
    .poll(async () => {
      const caret = await cursor.boundingBox();
      const line = await paragraph.boundingBox();
      return !!caret && !!line && caret.y <= line.y + line.height + 28;
    })
    .toBe(true);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-running-1280-light.png` });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(cursor).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await expect.poll(stops).toBe(1);
});

test('a rejected citation draft is withdrawn before the user sees the recovery outcome', async ({ page }) => {
  const { task, conversations } = await fixture(page, true);
  const { answer: _answer, ...running } = task(firstId);
  const candidate = '这段候选回答用了缺少阅读记录的引用';
  const blocked = {
    ...running,
    status: 'blocked',
    blocker: 'answer_citations_unverified',
    canResume: true,
    deliveries: [
      {
        deliveryId: 'answer',
        kind: 'answer',
        status: 'incomplete',
        label: '回答用户问题',
        required: true,
        reason: 'answer_citations_unverified',
        nextAction: 'verify_material_citations',
      },
    ],
  };
  const reject = deferred<void>();
  let finished = false;
  await page.route('**/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: conversations[0],
          messages: [],
          references: [],
          sequence: finished ? 3 : 1,
          tasks: [finished ? blocked : { ...running, currentMessageId: 'draft', currentText: candidate }],
        },
      },
    }),
  );
  await page.route('**/conversations/*/events?*', async route => {
    await reject.promise;
    if (finished) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    finished = true;
    const events = [
      { sequence: 2, kind: 'message_closed', payload: { messageId: 'draft', discarded: true } },
      { sequence: 3, kind: 'result', payload: { task: blocked } },
    ].map(event => ({
      ...event,
      eventId: 'event-' + event.sequence,
      schemaVersion: 2,
      taskId: running.id,
      conversationId: firstId,
      occurredAt: running.updatedAt,
    }));
    return route.fulfill({
      contentType: 'text/event-stream',
      body: events.map(e => `event: ${e.kind}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
    });
  });
  try {
    await agentPage(page);
    await expect(page.getByLabel('Agent 回答')).toContainText(candidate);
    reject.resolve();
    const reason = page.getByText('回答中的引用缺少阅读记录。', { exact: true });
    await expect(reason).toBeVisible();
    await expect(page.getByText(candidate)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '继续任务', exact: true })).toBeEnabled();
    await expect(page.locator('[data-slot="chain-of-thought-trigger"]').first()).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.reload();
    await expect(reason).toBeVisible();
    await expect(page.getByText(candidate)).toHaveCount(0);
  } finally {
    reject.resolve();
  }
});

test('live reading has an inline spinner and keeps the timeline closed when paused or continued', async ({ page }) => {
  const { task, conversations, submissions } = await fixture(page, true);
  const running = {
    ...task(firstId),
    answer: '',
    workflow: { type: 'organize_capture', step: 'read_source' },
  };
  const paused = { ...running, status: 'blocked', blocker: 'model_output_limit', canResume: true };
  let didPause = false;
  const pause = deferred<void>();
  await page.route('**/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: conversations[0],
          tasks: [didPause ? paused : running],
          messages: [],
          references: [],
          sequence: didPause ? 1 : 0,
        },
      },
    }),
  );
  await page.route('**/conversations/*/events?*', async route => {
    await pause.promise;
    if (didPause) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    didPause = true;
    const event = {
      schemaVersion: 2,
      conversationId: firstId,
      taskId: running.id,
      eventId: 'reading-paused',
      sequence: 1,
      kind: 'result',
      payload: { task: paused },
    };
    return route.fulfill({
      contentType: 'text/event-stream',
      body: `event: result\ndata: ${JSON.stringify(event)}\n\n`,
    });
  });
  try {
    await agentPage(page);
    const group = page.getByRole('group', { name: '执行步骤' });
    const trigger = group.locator('[data-slot="chain-of-thought-trigger"]');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger.getByRole('status')).toHaveText('正在读取材料');
    const spinner = trigger.locator('[data-slot="spinner"]');
    await expect(spinner).toBeVisible();
    const transform = await spinner.evaluate(el => getComputedStyle(el).transform);
    await expect.poll(() => spinner.evaluate(el => getComputedStyle(el).transform)).not.toBe(transform);
    pause.resolve();
    await expect(page.getByText(/模型已达到单次输出上限/)).toBeVisible();
    await expect(spinner).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeEditable();
    await page.getByRole('button', { name: '重试读取', exact: true }).click();
    await expect.poll(() => submissions[0]).toMatchObject({ action: 'resume', targetTaskId: running.id });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  } finally {
    pause.resolve();
  }
});

test('an edit timeout reopens at its saved segment and continues the original task', async ({ page }) => {
  const { conversations, task, submissions } = await fixture(page);
  const paused = {
    ...task(firstId),
    goal: '分段修改文章',
    answer: '',
    status: 'blocked',
    blocker: 'model_request_timeout',
    canResume: true,
    toolCalls: 4,
    editProgress: {
      savedSegments: 2,
      lastSavedLabel: '工作原理',
      lastSavedRevision: 8,
      nextSegmentLabel: '异常恢复',
    },
  };
  await page.route('**/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: { conversation: conversations[0], tasks: [paused], messages: [], references: [], sequence: 0 },
      },
    }),
  );
  await agentPage(page);
  const banner = page.locator('[data-slot="task-banner"]');
  await expect(banner).toContainText('等待模型响应超时，任务已暂停。');
  await page.reload();
  await expect(banner).toContainText('已保存 2 段，最近保存「工作原理」（版本 8）。下一段是「异常恢复」。');
  await expect(page.locator('[data-slot="chain-of-thought-trigger"]').first()).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await banner.getByRole('button', { name: '继续任务' }).click();
  await expect
    .poll(() => submissions[0])
    .toMatchObject({
      action: 'resume',
      targetTaskId: paused.id,
      expectedGoalRevision: paused.goalRevision,
    });
});

test('05-05 proposal cards: comparison focus, draft adjustment, original approval replay, parameters and capture', async ({
  page,
}) => {
  await fixture(page);
  const now = new Date().toISOString();
  const base = {
    taskId: 'task-proposals',
    targetId: documentId,
    baseRevision: 14,
    goalRevision: 1,
    digest: 'a'.repeat(64),
    status: 'pending' as const,
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const proposals: BackendComponents['schemas']['AgentProposal'][] = [
    { ...base, id: 'proposal-document', kind: 'document_edit', summary: '修改文章' },
    { ...base, id: 'proposal-service', kind: 'mcp_action', summary: '创建 Issue' },
    { ...base, id: 'proposal-capture', kind: 'capture_note', summary: '收集摘录' },
  ];
  const task = () => ({
    id: base.taskId,
    conversationId: firstId,
    goal: '改写笔记，创建提醒并收集摘录',
    goalRevision: 1,
    status: 'waiting_confirmation',
    modelId: 'fixture',
    plan: '',

    answer: '已准备好修改建议，请核对后确认。',
    toolCalls: 3,
    modelRequests: 2,
    activeMillis: 41000,
    authorization: 1,
    materials: [],
    proposals,
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  });
  const decisions: Record<string, unknown>[] = [];
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '05-05 提案卡片', sequence: 0 },
        messages: [],
        tasks: [task()],
        references: [],
        sequence: 0,
      });
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    const p = proposals.find(p => path.includes(p.id));
    if (p && route.request().method() === 'GET')
      return json({
        proposal: p,
        beforeTitle: p.kind === 'mcp_action' ? 'GitHub / create_issue' : '思考，快与慢',
        beforeMarkdown:
          p.kind === 'mcp_action'
            ? '资源：donts/kb\n基准版本：3\n风险：high'
            : p.kind === 'capture_note'
              ? ''
              : '大多数判断错误来自系统 1 的捷径，而系统 2 懒得去检查它。',
        afterTitle: p.kind === 'capture_note' ? '锚定效应摘录' : '思考，快与慢',
        afterMarkdown:
          p.kind === 'mcp_action'
            ? JSON.stringify({
                repository: 'donts/kb',
                title: '整理锚定效应笔记',
                body: '先记录自己的估价。'.repeat(30),
              })
            : p.kind === 'capture_note'
              ? '第一行：先独立估价。\n第二行：再比较报价。\n第三行：回到真实价值。\n第四行：延后阅读。'
              : '我们犯的错，多半是系统 1 抄了近道，系统 2 又懒得把关。',
        beforeContent: null,
        afterContent: null,
        warnings: [],
        changedBlockIds: ['b'],
      });
    if (p && path.endsWith('/confirm')) {
      decisions.push(route.request().postDataJSON());
      if (decisions.length === 1)
        return route.fulfill({ status: 503, json: { code: 'temporarily_unavailable', desc: '测试断线' } });
      p.status = 'applied';
      p.receipt = {
        action: p.kind,
        targetId: p.targetId,
        operationId: route.request().postDataJSON().operationId,
        ...(p.kind === 'mcp_action'
          ? {
              externalResult: {
                text: ['Issue #21 已创建'],
                resources: [{ uri: 'https://example.test/issues/21', title: '查看 Issue #21' }],
              },
            }
          : {}),
        revision: 15,
        resultHash: 'fixture-result',
        changedBlockIds: ['b'],
      };
      return json(p);
    }
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const doc = page.getByRole('region', { name: '文章修改提案' });
  await expect(doc.getByRole('heading', { name: '修改《思考，快与慢》' })).toBeVisible();
  expect(decisions).toHaveLength(0);
  const compare = doc.getByRole('button', { name: '查看差异' });
  await compare.click();
  const review = page.getByRole('region', { name: '审阅文章', exact: true });
  await expect(review).toBeVisible();
  await review.getByRole('tab', { name: '查看差异' }).click();
  await expect(review.getByLabel('提案文字差异')).toContainText('大多数判断错误');
  await page.keyboard.press('Escape');
  await expect(compare).toBeFocused();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('已有草稿');
  await compare.click();
  await review.getByRole('button', { name: '让助手调整…' }).click();
  await expect(input).toHaveValue('已有草稿\n\n请调整：');
  await expect(page.getByRole('button', { name: '补充到当前任务', exact: true })).toBeVisible();
  await expect(input).toBeFocused();
  expect(decisions).toHaveLength(0);
  const service = page.getByRole('region', { name: '服务操作提案' });
  await service.getByRole('button', { name: '查看参数' }).click();
  const params = page.getByRole('dialog', { name: '全部参数' });
  await expect(params.getByRole('table')).toContainText('repository');
  await params.getByText('展开', { exact: true }).click();
  await expect(params.getByText('先记录自己的估价。'.repeat(30), { exact: true })).toBeVisible();
  await expect(params.getByText('展开', { exact: true })).toBeHidden();
  await params.getByText('收起', { exact: true }).click();
  await expect(params.getByText('先记录自己的估价。'.repeat(30), { exact: true })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(service.getByRole('button', { name: '查看参数' })).toBeFocused();
  await compare.click();
  await expect(review.getByRole('button', { name: '让助手调整…', exact: true })).toBeVisible();
  await expect(review.getByRole('button', { name: '放弃提案', exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const buttons = await Promise.all(
        ['确认保存', '让助手调整…', '放弃提案'].map(name =>
          review.getByRole('button', { name, exact: true }).boundingBox(),
        ),
      );
      return Math.max(...buttons.map(box => box!.y)) - Math.min(...buttons.map(box => box!.y));
    })
    .toBeLessThanOrEqual(1);
  await review.getByRole('button', { name: '返回对话' }).click();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await doc.scrollIntoViewIfNeeded();
    await page.screenshot({ animations: 'disabled', path: `${shots}/agent-proposals-1280-${theme}.png` });
    await service.screenshot({ animations: 'disabled', path: `${shots}/agent-service-1280-${theme}.png` });
  }
  await captureScenes(page, 'service-page', async () => {
    await service.scrollIntoViewIfNeeded();
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await service.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-service-375-dark.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  const panelProposal = panel.getByRole('region', { name: '文章修改提案' });
  await panelProposal.getByRole('button', { name: '查看差异' }).click();
  await expect(review).toBeVisible();
  await expect(page.getByRole('dialog', { name: '审阅文章', exact: true })).toHaveCount(0);
  await expect(review.getByRole('button', { name: '确认保存' })).toBeVisible();
  await expect(review.getByRole('button', { name: '让助手调整…', exact: true })).toBeVisible();
  await expect(review.getByRole('button', { name: '放弃提案', exact: true })).toBeVisible();
  expect(decisions).toHaveLength(0);
  await review.getByRole('button', { name: '让助手调整…', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue(
    '已有草稿\n\n请调整：\n\n请调整：',
  );
  await expect(panel.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeFocused();
  expect(decisions).toHaveLength(0);
  const panelService = panel.getByRole('region', { name: '服务操作提案' });
  await expect(panelService.getByRole('button', { name: '拒绝', exact: true })).toBeHidden();
  await panelService.getByRole('button', { name: '更多提案操作' }).click();
  await expect(page.getByRole('menuitem', { name: '拒绝', exact: true })).toBeVisible();
  expect(decisions).toHaveLength(0);
  await page.keyboard.press('Escape');
  await panelProposal.getByRole('button', { name: '查看差异' }).click();
  await expect
    .poll(async () => {
      const boxes = await Promise.all(
        ['确认保存', '让助手调整…', '放弃提案'].map(name =>
          review.getByRole('button', { name, exact: true }).boundingBox(),
        ),
      );
      return Math.max(...boxes.map(box => box!.y)) - Math.min(...boxes.map(box => box!.y));
    })
    .toBeLessThanOrEqual(1);
  await review.getByRole('button', { name: '返回对话' }).click();

  await captureScenes(page, 'panel-proposal', async () => {
    await panelProposal.scrollIntoViewIfNeeded();
  });
  await panel.getByRole('button', { name: '展开为完整页' }).click();
  const capture = page.getByRole('region', { name: '收集条目提案' });
  await expect(capture.getByRole('button', { name: '保存到收集箱' })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await capture.screenshot({ animations: 'disabled', path: `${shots}/agent-capture-1280-dark.png` });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(service.getByRole('heading', { name: '在 donts/kb 创建 Issue' })).toBeVisible();
  const multiline = '保留工作草稿。\n'.repeat(5) + '批准前核对参数。';
  await input.fill(multiline);
  const details = service.getByRole('button', { name: '查看参数' });
  const confirm = service.getByRole('button', { name: '确认执行' });
  await page.getByRole('log', { name: 'Agent 对话' }).evaluate(log => log.scrollTo({ top: 0, behavior: 'instant' }));
  const latest = page.getByRole('button', { name: '回到最新' });
  await expect(latest).toBeVisible();
  await details.evaluate(button => {
    const log = button.closest('[role="log"]')!;
    log.scrollTop += button.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom + 4;
  });
  for (const control of [details, confirm, latest]) {
    await expect
      .poll(() =>
        control.evaluate(button => {
          const r = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      )
      .toBe(true);
  }
  await page.screenshot({ animations: 'disabled', path: `${shots}/web-375-approval-multiline.png` });
  const box = await details.boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(params).toBeVisible();
  expect(decisions).toHaveLength(0);
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue(multiline);
  await doc.scrollIntoViewIfNeeded();
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-proposals-375-light.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await doc.getByRole('button', { name: '查看差异' }).click();
  await review.getByRole('button', { name: '确认保存' }).click();
  await expect(review.getByText('结果尚未确认，原操作已保留。', { exact: true })).toBeVisible();
  await page.reload();
  await doc.getByRole('button', { name: '查看原提案' }).click();
  await review.getByRole('button', { name: '核实结果' }).click();
  await expect(doc.getByText('已保存修改', { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(2);
  expect(decisions[1]).toEqual(decisions[0]);
  await capture.getByText('查看完整正文', { exact: true }).click();
  await expect(capture.getByLabel('完整收集正文')).toContainText('第四行：延后阅读。');
  await capture.getByRole('button', { name: '保存到收集箱', exact: true }).click();
  await expect(capture.getByText('已应用', { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(3);
  await confirm.scrollIntoViewIfNeeded();
  await confirm.click();
  await expect(service.getByText('服务已返回成功回执')).toBeVisible();
  await expect(service.getByRole('link', { name: '查看 Issue #21' })).toHaveAttribute(
    'href',
    'https://example.test/issues/21',
  );
  expect(decisions).toHaveLength(4);
  await expect(input).toHaveValue(multiline);
});

test('05-05 task banners: queued edit, guarded withdrawal, new-budget resume and stopped state', async ({ page }) => {
  await fixture(page);
  const now = new Date().toISOString();
  const base = {
    conversationId: firstId,
    goalRevision: 1,
    modelId: 'fixture',
    plan: '',

    toolCalls: 0,
    modelRequests: 0,
    activeMillis: 0,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  };
  const tasks = [
    { ...base, id: 'banner-queued', goal: '接下来整理核心观点', status: 'queued', canManageQueuedTask: true },
    {
      ...base,
      id: 'banner-blocked',
      goal: '继续研究锚定效应',
      status: 'blocked',
      blocker: 'execution_interrupted',
      canResume: true,
    },
    {
      ...base,
      id: 'output-limit',
      goal: '读取文章结构',
      status: 'blocked',
      blocker: 'model_output_limit',
      canResume: true,
      toolCalls: 8,
    },
    { ...base, id: 'banner-limit', goal: '进一步查阅全部材料', status: 'blocked', blocker: 'agent_budget_exhausted' },
    { ...base, id: 'banner-stopped', goal: '暂停这次研究', status: 'cancelled' },
  ];
  const actions: string[] = [];
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '05-05 任务横幅', sequence: 0 },
        messages: [],
        tasks,
        references: [],
        sequence: 0,
      });
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    if (path.endsWith('/messages') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const t = tasks.find(item => item.id === body.targetTaskId);
      if (t && body.action === 'resume') {
        actions.push(`resume:${t.id}`);
        return json({
          resolution: 'task_resumed',
          userMessage: {
            id: 'msg-resume',
            conversationId: firstId,
            role: 'user',
            kind: 'user_input',
            content: '继续执行',
            action: 'resume',
            linkedTaskId: t.id,
            targetTaskId: t.id,
            targetGoalRevision: t.goalRevision,
            references: [],
            usage: null,
            createdAt: now,
          },
          assistantMessage: null,
          task: t,
          sequence: 1,
        });
      }
    }
    const t = tasks.find(t => path.includes(t.id));
    if (t && path.endsWith('/queue-action')) {
      expect(route.request().postDataJSON()).toMatchObject({
        action: 'withdraw',
        goalRevision: 2,
        operationId: expect.any(String),
      });
      actions.push('withdraw');
      return json(Object.assign(t, { status: 'cancelled', queueDisposition: 'removed', canManageQueuedTask: false }));
    }
    if (t && route.request().method() === 'PATCH') {
      t.goal = route.request().postDataJSON().instruction;
      t.goalRevision++;
      return json(t);
    }
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const log = page.getByRole('log');
  const queued = log.locator('[data-row-key="banner-queued"]');
  await queued.getByRole('button', { name: '编辑', exact: true }).click();
  const input = queued.getByRole('textbox', { name: '新的排队目标' });
  await expect(input).toBeFocused();
  await input.fill('先整理定义');
  await queued.getByRole('button', { name: '保存排队目标' }).click();
  await expect(queued.getByRole('textbox')).toBeHidden();
  await expect(
    queued.locator('[data-from=task] [data-slot=message-content]').filter({ hasText: /^先整理定义$/ }),
  ).toBeVisible();
  await expect(log.getByText('本次处理已达到执行上限', { exact: false })).toBeAttached();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await log.evaluate(el => {
      el.scrollTop = 0;
    });
    await page.screenshot({ animations: 'disabled', path: `${shots}/agent-banners-1280-${theme}.png` });
  }
  const limited = log.locator('[data-row-key="output-limit"]');
  await expect(limited.locator('[data-slot="chain-of-thought-trigger"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(limited.getByText(/模型已达到单次输出上限/)).toBeVisible();
  await expect(limited.getByRole('button', { name: '继续任务', exact: true })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeEditable();
  await limited.getByRole('button', { name: '继续任务', exact: true }).click();
  await expect.poll(() => actions.filter(action => action === 'resume:output-limit')).toHaveLength(1);
  await log.locator('[data-row-key="banner-blocked"]').getByRole('button', { name: '继续任务', exact: true }).click();
  await expect.poll(() => actions.filter(action => action === 'resume:banner-blocked')).toHaveLength(1);
  await queued.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(() => actions.filter(x => x === 'withdraw').length).toBe(1);
  await expect(queued).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await log.evaluate(el => {
    el.scrollTop = 0;
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-banners-375-light.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('streamed prose preserves already displayed lines and finishes without collapsing a cursor row', async ({
  page,
}) => {
  const { task } = await fixture(page, true);
  const prefix = '甲'.repeat(119) + '。' + '乙'.repeat(12) + '锚' + '丙'.repeat(47);
  const live = { ...task(firstId), answer: null, currentMessageId: 'prose', currentText: prefix };
  await page.route('**/api/v1/agent/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: { id: firstId, title: '中文流式回答' },
          messages: [],
          tasks: [live],
          references: [],
          sequence: 0,
        },
      },
    }),
  );
  let frame = '';
  const publish = (sequence: number, kind: string, payload: Record<string, unknown>) => {
    const event = {
      schemaVersion: 2,
      conversationId: firstId,
      taskId: live.id,
      eventId: 'prose-' + sequence,
      sequence,
      kind,
      payload,
    };
    frame = 'event: ' + kind + '\ndata: ' + JSON.stringify(event) + '\n\n';
  };
  await page.route('**/api/v1/agent/conversations/*/events?*', route => {
    const body = frame || ': heartbeat\n\n';
    frame = '';
    return route.fulfill({ contentType: 'text/event-stream', body });
  });
  await page.goto('/agent?c=' + firstId);
  const answer = page.getByLabel('Agent 回答');
  await expect(answer).toContainText('锚');
  const anchor = () =>
    answer.evaluate(el => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const index = walker.currentNode.textContent?.indexOf('锚') ?? -1;
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(walker.currentNode, index);
        range.setEnd(walker.currentNode, index + 1);
        const char = range.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return { x: char.x - box.x, y: char.y - box.y };
      }
      throw new Error('missing reading anchor');
    });
  const before = await anchor();
  publish(1, 'message_delta', { messageId: 'prose', text: '丁' });
  await expect(answer).toContainText('丁');
  const after = await anchor();
  expect(after.x, 'inline reading position').toBeCloseTo(before.x, 2);
  expect(after.y, 'previous line stays in place').toBeCloseTo(before.y, 2);
  const streamingHeight = (await answer.boundingBox())!.height;
  publish(2, 'result', { task: { ...live, status: 'completed', answer: prefix + '丁' } });
  await expect(answer).toHaveAttribute('data-streaming', 'false');
  expect(
    Math.abs((await answer.boundingBox())!.height - streamingHeight),
    'identical final text must retain its height',
  ).toBeLessThan(1);
});

test('05-06 SSE deltas render citations and a sequence gap resynchronizes the authoritative result', async ({
  page,
}) => {
  const { task } = await fixture(page, true);
  const material = {
    id: 'stream-source',
    title: '流式来源',
    documentId,
    revision: 1,
    sha256: 'fixture',
    characters: 12,
    readCharacters: 12,
    byteSize: 36,
  };
  const current = {
    ...task(firstId),
    plan: '检查流式来源',
    answer: null,
    currentMessageId: 'stream-live',
    currentText: '开始：',
    materials: [material],
  };
  let snapshots = 0;
  let streams = 0;
  await page.route('**/api/v1/agent/conversations/*/snapshot', route => {
    snapshots++;
    return route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: { id: firstId, title: '05-06 流式与重同步' },
          messages: [],
          references: [],
          sequence: snapshots > 1 ? 4 : 0,
          tasks: [
            {
              ...current,
              ...(snapshots > 1
                ? {
                    status: 'completed',
                    usedSources: [{ sourceTaskId: current.id, material }],
                    answer: '重同步后的完整回答[依据](dontskb-material:stream-source)',
                  }
                : {}),
            },
          ],
        },
      },
    });
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/v1/agent/conversations/*/events?*', async route => {
    streams++;
    if (streams > 1) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    await gate;
    const frame = (sequence: number, text: string) =>
      `event: message_delta\ndata: ${JSON.stringify({ schemaVersion: 2, conversationId: firstId, taskId: current.id, eventId: 'stream-' + sequence, sequence, kind: 'message_delta', payload: { messageId: 'stream-live', text } })}\n\n`;
    return route.fulfill({
      contentType: 'text/event-stream',
      body: frame(1, '流式回答') + frame(2, '[依据](dontskb-material:stream-source)'),
    });
  });
  await page.route('**/api/v1/agent/tasks/*/materials/*?*', route =>
    route.fulfill({ json: { code: 'success', desc: '', data: { material, offset: 0, text: '流式来源的真实摘录' } } }),
  );
  await page.goto('/agent?c=' + firstId);
  await expect(page.getByLabel('正在输出')).toBeVisible();
  release();
  await expect(page.getByLabel('Agent 回答')).toContainText('流式回答');
  const streamSourcesToggle = page.getByRole('button', { name: /本回答引用了 1 份来源/ });
  await expect(streamSourcesToggle).toHaveCount(0);
  // 下次连接跳过序号 3 时，不补造增量，而以新快照为准。
  await page.route('**/api/v1/agent/conversations/*/events?*', route =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `event: message_delta\ndata: ${JSON.stringify({ schemaVersion: 2, conversationId: firstId, taskId: current.id, eventId: 'gap', sequence: 7, kind: 'message_delta', payload: { messageId: 'stream-live', text: '不得拼接' } })}\n\n`,
    }),
  );
  await expect(page.getByLabel('Agent 回答')).toContainText('重同步后的完整回答');
  await expect(streamSourcesToggle).toBeVisible();
  await streamSourcesToggle.click();
  const streamSource = page.getByRole('button', { name: '来源 1：流式来源' });
  await expect(streamSource).toBeVisible();
  await streamSource.click();
  const streamDialog = page.getByRole('dialog', { name: '流式来源' });
  await expect(streamDialog).toContainText('流式来源的真实摘录');
  await streamDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.getByLabel('Agent 回答')).not.toContainText('不得拼接');
  await expect.poll(() => snapshots).toBeGreaterThan(2);
  await expect(page.getByLabel('正在输出')).toHaveCount(0);
  const stepsTrigger = page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first();
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(stepsTrigger).toContainText('已回复');
  await expect(page.getByLabel('Agent 回答')).toContainText('重同步后的完整回答');
  await stepsTrigger.press('Enter');
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'true');
  await stepsTrigger.press('Enter');
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
});

test('streaming keeps the composer fixed and preserves a detached reading position', async ({ page }) => {
  const { task } = await fixture(page, true);
  await page.setViewportSize({ width: 390, height: 720 });
  const current = {
    ...task(firstId),
    answer: null,
    currentMessageId: 'scroll-live',
    currentText: Array.from({ length: 40 }, (_, index) => `原有内容 ${index}。`).join('\n\n'),
  };
  await page.route('**/api/v1/agent/conversations/*/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: { conversation: { id: firstId }, messages: [], references: [], sequence: 0, tasks: [current] },
      },
    }),
  );
  let frames: string[] = [];
  await page.route('**/api/v1/agent/conversations/*/events?*', route => {
    const next = frames;
    frames = [];
    return route.fulfill({ contentType: 'text/event-stream', body: next.join('') || ': heartbeat\n\n' });
  });
  let sequence = 0;
  function append(ending: string) {
    frames.push(
      `event: message_delta\ndata: ${JSON.stringify({
        schemaVersion: 2,
        conversationId: firstId,
        taskId: current.id,
        eventId: 'scroll-' + ++sequence,
        sequence,
        kind: 'message_delta',
        payload: {
          messageId: 'scroll-live',
          text: '\n\n' + Array.from({ length: 12 }, (_, index) => `${ending} ${index}。`).join('\n\n'),
        },
      })}\n\n`,
    );
  }
  await page.goto('/agent?c=' + firstId);
  const timeline = page.getByRole('log', { name: 'Agent 对话' });
  const composer = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const row = timeline.locator('article').first();
  await expect(row).toContainText('原有内容 39。');
  await expect.poll(() => timeline.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2);
  type ScrollSample = {
    phase: 'following' | 'scrolling' | 'detached' | 'returning' | 'resumed';
    bottomGap: number;
    scrollTop: number;
    composerTop: number;
    rowTop: number;
    height: number;
  };
  type MeasuringWindow = Window & {
    agentScrollMeasurement?: { phase: ScrollSample['phase']; frames: ScrollSample[]; stopped: boolean };
  };
  await timeline.evaluate(el => {
    const samples: NonNullable<MeasuringWindow['agentScrollMeasurement']> = {
      phase: 'following',
      frames: [],
      stopped: false,
    };
    const input = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="给 Agent 发送消息"]')!;
    const answerRow = el.querySelector('article')!;
    function sample() {
      if (samples.stopped) return;
      samples.frames.push({
        phase: samples.phase,
        bottomGap: el.scrollHeight - el.scrollTop - el.clientHeight,
        scrollTop: el.scrollTop,
        composerTop: input.getBoundingClientRect().top,
        rowTop: answerRow.getBoundingClientRect().top,
        height: el.clientHeight,
      });
      window.requestAnimationFrame(sample);
    }
    (window as MeasuringWindow).agentScrollMeasurement = samples;
    window.requestAnimationFrame(sample);
  });
  const setPhase = (phase: ScrollSample['phase']) =>
    page.evaluate(value => {
      (window as MeasuringWindow).agentScrollMeasurement!.phase = value;
    }, phase);
  const bottomGap = () => timeline.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
  const scrollTop = () => timeline.evaluate(el => el.scrollTop);
  await expect(composer).toBeInViewport();
  append('跟随生成');
  await expect(row).toContainText('跟随生成 11。');
  await expect.poll(bottomGap).toBeLessThan(2);

  await setPhase('scrolling');
  await timeline.hover();
  await page.mouse.wheel(0, -80);
  await expect.poll(bottomGap).toBeGreaterThan(60);
  const readingTop = await scrollTop();
  await setPhase('detached');
  append('脱离后生成');
  await expect(row).toContainText('脱离后生成 11。');
  await expect.poll(scrollTop).toBeCloseTo(readingTop, 0);
  const jump = page.getByRole('button', { name: '回到最新' });
  await expect(jump).toBeVisible();

  await setPhase('returning');
  await jump.click();
  await expect.poll(bottomGap).toBeLessThan(2);
  await setPhase('resumed');
  append('再次跟随生成');
  await expect(row).toContainText('再次跟随生成 11。');
  await expect.poll(bottomGap).toBeLessThan(2);
  await expect(jump).toHaveCount(0);
  const samples = await page.evaluate(() => {
    const measurement = (window as MeasuringWindow).agentScrollMeasurement!;
    measurement.stopped = true;
    return measurement.frames;
  });
  const range = (values: number[]) => Math.max(...values) - Math.min(...values);
  const following = samples.filter(frame => frame.phase === 'following' || frame.phase === 'resumed');
  const detached = samples.filter(frame => frame.phase === 'detached');
  expect(following.length).toBeGreaterThan(2);
  expect(detached.length).toBeGreaterThan(2);
  expect(Math.max(...following.map(frame => frame.bottomGap))).toBeLessThanOrEqual(2);
  expect(range(detached.map(frame => frame.rowTop))).toBeLessThanOrEqual(1);
  expect(range(samples.map(frame => frame.composerTop))).toBeLessThanOrEqual(1);
  expect(range(samples.map(frame => frame.height))).toBeLessThanOrEqual(1);
});

test('05-06 simulated native keyboard keeps the composer above the reported overlap', async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await agentPage(page);
  await page.evaluate(() => {
    document.documentElement.dataset.platform = 'mobile';
    document.documentElement.style.setProperty('--mobile-safe-bottom', '20px');
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', '240px');
  });
  await expect
    .poll(async () => {
      const box = await page.locator('main form').boundingBox();
      return !!box && box.y + box.height <= 812 - 240 + 1;
    })
    .toBe(true);
});

test('09-04 thinking, unified tools and page creation remain a proposal until its receipt arrives', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { task, conversations } = await fixture(page, true);
  conversations[0]!.title = '阅读计划';
  const createdId = '09040000-0000-4000-8000-000000000003';
  let proposal: BackendComponents['schemas']['AgentProposal'] = {
    id: 'create-proposal',
    taskId: 'task-' + firstId,
    kind: 'document_create',
    targetId: 'create-operation',
    baseRevision: 0,
    goalRevision: 1,
    digest: 'b'.repeat(64),
    status: 'pending',
    summary: '创建阅读计划',
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const detail = () => ({
    proposal,
    beforeTitle: '',
    beforeMarkdown: '',
    afterTitle: '阅读计划',
    afterMarkdown: '每天阅读一章，并记录问题。',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    warnings: [],
  });
  let current = {
    ...task(firstId),
    goal: '根据阅读笔记整理一份每周阅读计划。',
    answer: '',

    currentAction: 'prepare_document_create',
    proposals: [proposal],
  };
  const itemBase = { taskId: current.id, kind: 'tool', durationMillis: 240, revision: 2 };
  const outline = {
    ...itemBase,
    id: 'outline',
    callId: 'call-read',
    name: 'read_document_blocks',
    status: 'completed',
    preview: '阅读计划 · 文章大纲',
    outputPreview: '已读取 3 个章节',
    startedAt: '2026-11-14T09:10:00Z',
  };
  const invalidTable = {
    ...itemBase,
    id: 'invalid-table',
    callId: 'call-table',
    name: 'prepare_document_create',
    status: 'needs_correction',
    preview: '阅读计划 · 每周阅读进度',
    outputPreview: '缺少表格列定义',
    startedAt: '2026-11-14T09:10:02Z',
  };
  let sequence = 0;
  let stream = 0;
  let confirms = 0;
  let treeReads = 0;
  let release!: () => void;
  const approvalReady = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/v1/document-tree', route => {
    treeReads++;
    return route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: [
          { id: documentId, title, parentId: null, position: 0 },
          ...(confirms ? [{ id: createdId, title: '阅读计划', parentId: null, position: 1 }] : []),
        ],
      },
    });
  });
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/execution-items')) return json({ items: [invalidTable, outline] });
    if (path.endsWith('/execution-items/outline'))
      return json({
        item: outline,
        input: JSON.stringify({ documentId, view: 'outline' }),
        output: JSON.stringify({ title: '阅读计划', headings: ['问题', '依据', '行动'] }),
        inputTruncated: false,
        outputTruncated: false,
      });
    if (path.endsWith('/execution-items/invalid-table'))
      return json({
        item: invalidTable,
        input: JSON.stringify({ title: '阅读计划', format: 'native' }),
        output: JSON.stringify({
          status: 'needs_correction',
          diagnostics: [{ path: 'table.columns', message: '缺少表格列定义' }],
        }),
        inputTruncated: false,
        outputTruncated: false,
      });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '阅读计划', sequence },
        messages: [],
        tasks: [{ ...current, proposals: sequence >= 3 ? [proposal] : [] }],
        references: [],
        sequence,
      });
    if (path.endsWith('/events')) {
      stream++;
      const frame = (sequence: number, kind: string, payload: unknown) =>
        `event: ${kind}\ndata: ${JSON.stringify({
          schemaVersion: 2,
          eventId: 'unified-' + sequence,
          conversationId: firstId,
          taskId: current.id,
          sequence,
          kind,
          payload,
        })}\n\n`;
      if (stream === 1) {
        sequence = 2;
        return route.fulfill({
          contentType: 'text/event-stream',
          body:
            frame(1, 'thinking_delta', { text: '先整理阅读目标，再准备新页面。' }) +
            frame(2, 'activity', { task: { ...current, proposals: [] } }),
        });
      }
      if (stream === 2) {
        await approvalReady;
        sequence = 3;
        current = { ...current, status: 'waiting_confirmation' };
        return route.fulfill({ contentType: 'text/event-stream', body: frame(3, 'approval', { task: current }) });
      }
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    if (path.endsWith('/proposals/create-proposal/confirm')) {
      confirms++;
      proposal = {
        ...proposal,
        status: 'applied',
        receipt: {
          action: 'document_create',
          targetId: createdId,
          operationId: 'confirmed-create',
          revision: 1,
          resultHash: 'hash',
          changedBlockIds: [],
        },
      };
      return json(proposal);
    }
    if (path.endsWith('/proposals/create-proposal')) return json(detail());
    return route.fallback();
  });
  await page.goto('/');
  await expect.poll(() => treeReads).toBeGreaterThan(0);
  await page.goto('/agent?c=' + firstId);
  const steps = page.getByRole('log').getByRole('group', { name: '执行步骤' });
  const timeline = steps.getByRole('list', { name: '执行时间线' });
  const reading = timeline.locator('[data-execution-record="outline"]');
  const warning = timeline.locator('[data-execution-record="invalid-table"]');
  const thinking = steps.locator('[data-slot="reasoning-trigger"]');
  const thoughts = steps.locator('[data-slot="reasoning"]');
  await expect(thinking).toHaveAttribute('aria-expanded', 'false');
  await thinking.press('Enter');
  await expect(thoughts).toContainText('先整理阅读目标，再准备新页面。');
  await expect(thoughts).not.toContainText('table.columns');
  await expect(timeline.getByRole('listitem')).toHaveCount(2);
  await expect(warning.locator('[data-slot="tool-trigger"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(warning.locator('[data-slot="execution-raw-detail"] pre').last()).toContainText('table.columns');
  const readTrigger = reading.getByRole('button', { name: 'read_document_blocks', exact: true });
  await expect(readTrigger).toHaveAttribute('aria-expanded', 'false');
  const raw = reading.locator('[data-slot="execution-raw-detail"]');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate(async () => {
      document.documentElement.dataset.theme = 'dark';
      await document.fonts.ready;
    });
    await readTrigger.press('Enter');
    await expect(readTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(raw.locator('pre').first()).toContainText(documentId);
    await expect(raw.locator('pre').last()).toContainText('行动');
    await reading.locator('[data-slot="tool-trigger"]').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await expect(readTrigger).toBeInViewport();
    await page.screenshot({ animations: 'disabled', path: `${shots}/inline-tool-success-${width}-dark.png` });
    await readTrigger.click();
    await page.getByRole('log').hover();
    await page.mouse.wheel(0, -2000);
    await expect(thinking).toBeInViewport();
    await expect(warning.getByRole('button', { expanded: true }).first()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await timeline.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ animations: 'disabled', path: `${shots}/inline-timeline-${width}-dark.png` });
    if (width === 375) {
      const diagnostic = warning.getByRole('heading', { name: '错误', exact: true });
      await diagnostic.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(diagnostic).toBeInViewport({ ratio: 1 });
      await page.screenshot({ animations: 'disabled', path: `${shots}/inline-tool-error-375-dark.png` });
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByText(/已判断为/)).toHaveCount(0);
  release();
  await expect(thinking).toHaveAttribute('aria-expanded', 'true');
  const card = page.getByRole('region', { name: '新建页面提案' });
  await expect(card.getByRole('heading', { name: '新建《阅读计划》' })).toBeVisible();
  await expect(card.getByText(/基于第/)).toHaveCount(0);
  await expect(card.getByRole('link', { name: '阅读计划' })).toHaveCount(0);
  expect(confirms).toBe(0);
  const readsBefore = treeReads;
  await card.getByRole('button', { name: '查看差异' }).click();
  await page.getByRole('region', { name: '审阅文章', exact: true }).getByRole('button', { name: '确认保存' }).click();
  await expect(card.getByText('已创建文章')).toBeVisible();
  await expect(card.getByRole('link', { name: '阅读计划' })).toHaveAttribute('href', '/documents/' + createdId);
  await page.goto('/');
  await expect.poll(() => treeReads).toBeGreaterThan(readsBefore);
  await expect(page.getByRole('treeitem', { name: /阅读计划/ })).toBeVisible();
  expect(confirms).toBe(1);
});

test('Cuelark Tool cards show compact success, running and expanded failure inside the conversation', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { task, conversations } = await fixture(page, true);
  conversations[0]!.title = '工具调用';
  const current = { ...task(firstId), goal: '检查搜索、查询与构建的运行结果。', answer: '', toolCalls: 3 };
  const call = (name: string, status: string, durationMillis: number, seconds: number) => ({
    id: name,
    taskId: current.id,
    callId: 'call-' + name,
    name,
    status,
    durationMillis,
    kind: 'tool',
    revision: 1,
    preview: '',
    outputPreview: '',
    startedAt: new Date(Date.UTC(2026, 10, 14, 9, 10, seconds)).toISOString(),
  });
  const calls = [
    call('web_search', 'completed', 1200, 0),
    call('sql.query', 'running', 0, 1),
    call('deploy', 'failed', 4800, 2),
  ];
  const failure = 'Error: build failed: Type error in src/routes/index.tsx:42';
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({ conversation: conversations[0], messages: [], tasks: [current], references: [], sequence: 0 });
    if (path.endsWith('/execution-items')) return json({ items: [...calls].reverse() });
    if (path.endsWith('/execution-items/deploy'))
      return json({
        item: calls[2],
        input: '{"env":"production"}',
        output: failure,
        inputTruncated: false,
        outputTruncated: false,
      });
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const timeline = page.getByRole('log').getByRole('list', { name: '执行时间线' });
  const cards = timeline.locator('[data-slot="tool"]');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0).getByRole('button', { name: 'web_search' })).toContainText('1.2s');
  await expect(cards.nth(1)).toHaveAttribute('data-status', 'running');
  await expect(cards.nth(1)).not.toContainText(/\d+s/);
  const failed = cards.nth(2);
  await expect(failed.getByRole('button', { name: 'deploy' })).toHaveAttribute('aria-expanded', 'true');
  await expect(failed.getByRole('heading', { name: '参数' })).toBeVisible();
  await expect(failed.getByRole('heading', { name: '错误' })).toBeVisible();
  await expect(failed.locator('pre').last()).toHaveText(failure);
  for (const [width, theme] of [
    [986, 'dark'],
    [375, 'dark'],
    [375, 'light'],
  ] as const) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate(async theme => {
      document.documentElement.dataset.theme = theme;
      await document.fonts.ready;
    }, theme);
    await timeline.scrollIntoViewIfNeeded();
    const sizes = await cards.evaluateAll(cards =>
      cards.map(card => {
        const bounds = card.getBoundingClientRect();
        const trigger = card.querySelector('button')!;
        return {
          width: bounds.width,
          top: bounds.top,
          bottom: bounds.bottom,
          height: bounds.height,
          trigger: trigger.getBoundingClientRect().height,
        };
      }),
    );
    if (width === 986) {
      expect(sizes[0]!.width).toBeCloseTo(654, 0);
      expect(Math.abs(sizes[2]!.height - 253)).toBeLessThanOrEqual(8);
      expect(Math.abs(sizes[2]!.bottom - sizes[0]!.top - 361)).toBeLessThanOrEqual(8);
    }
    const name = timeline.getByText('web_search', { exact: true });
    expect(await name.evaluate(el => getComputedStyle(el).fontFamily.split(',')[0])).toContain('Geist Mono Variable');
    expect(
      await page.evaluate(() =>
        [...document.fonts].some(font => font.family.includes('Geist Mono Variable') && font.status === 'loaded'),
      ),
    ).toBe(true);
    for (const size of sizes) expect(size.trigger).toBe(44);
    expect(sizes[0]!.height).toBe(46);
    expect(sizes[1]!.height).toBe(46);
    expect(sizes[1]!.top - sizes[0]!.bottom).toBe(8);
    expect(sizes[2]!.top - sizes[1]!.bottom).toBe(8);
    expect(await timeline.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await timeline.screenshot({ animations: 'disabled', path: `${shots}/tool-cards-${width}-${theme}.png` });
    await page.screenshot({ animations: 'disabled', path: `${shots}/tool-chat-${width}-${theme}.png` });
  }
});

test('27-step inline execution timeline, anchored pagination, raw logs and a distinct answer in the real Agent route', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixture(page, true);
  const taskId = 'task-' + firstId;
  const base = { taskId, durationMillis: 120, startedAt: '2026-11-14T00:00:00Z', revision: 2 };
  const narration = {
    ...base,
    id: 'narration',
    callId: 'reply-1',
    kind: 'message',
    name: 'assistant',
    status: 'completed',
    preview: '先检查文章结构，再生成图表。',
    outputPreview: '',
  };
  const failed = {
    ...base,
    id: 'failed-attempt',
    callId: 'call-1',
    kind: 'tool',
    name: 'prepare_document_create',
    status: 'needs_correction',
    preview: '{"title":"MySQL 架构"}',
    outputPreview: '表格缺少列定义',
    errorCode: 'needs_correction',
  };
  const corrected = {
    ...base,
    id: 'corrected-attempt',
    callId: 'call-2',
    kind: 'tool',
    name: 'prepare_document_create',
    status: 'running',
    preview: '{"title":"修正后的 MySQL 架构"}',
    outputPreview: '',
    revision: 1,
  };
  const routineItems = Array.from({ length: 25 }, (_, index) => ({
    ...base,
    id: `routine-${index}`,
    callId: `routine-call-${index}`,
    kind: 'tool',
    name: ['load_skill_through_path', 'open_reference', 'execute', 'tavily_search', 'write_file'][index % 5],
    status: 'completed',
    preview: `合成步骤参数 ${index + 1}`,
    outputPreview: '',
    startedAt: new Date(Date.parse(base.startedAt) - (25 - index) * 1000).toISOString(),
  }));
  let earlierAttempts = 0;
  let finished = false;
  let detailAttempts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const current = () => ({
    id: taskId,
    conversationId: firstId,
    goal: ['生成 MySQL 架构图', ...Array.from({ length: 35 }, (_, index) => `合成要求 ${index + 1}`)].join('\n'),
    goalRevision: 1,
    modelId: 'fixture',
    modelRequests: 2,
    toolCalls: 27,
    activeMillis: 515000,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    plan: '',
    createdAt: '2026-11-14T00:00:00Z',
    updatedAt: '2026-11-14T00:00:00Z',
    status: finished ? 'completed' : 'running',
    answer: finished ? 'MySQL 架构图已准备好。' : undefined,
    ...(finished ? {} : { currentMessageId: 'diagram-live', currentText: '' }),

    currentAction: finished ? 'model' : 'prepare_document_create',
  });
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '执行时间线', sequence: finished ? 2 : 0, attention: [] },
        messages: [],
        tasks: [current()],
        references: [],
        sequence: finished ? 2 : 0,
      });
    if (path.endsWith('/execution-items')) {
      if (new URL(route.request().url()).searchParams.has('cursor')) {
        if (++earlierAttempts === 1)
          return route.fulfill({ status: 503, json: { code: 'service_unavailable', desc: '', data: null } });
        return json({ items: routineItems.slice(0, 12).reverse() });
      }
      return json({
        items: [corrected, failed, narration, ...routineItems.slice(12).reverse()],
        nextCursor: 'earlier',
      });
    }
    if (path.endsWith('/execution-items/routine-12'))
      return json({
        item: routineItems[12],
        input: '{"command":"synthetic command"}',
        output: '{"exitCode":0,"stdout":"synthetic output"}',
        inputTruncated: false,
        outputTruncated: false,
      });
    if (path.includes('/execution-items/')) {
      if (++detailAttempts === 1)
        return route.fulfill({
          status: 503,
          json: { code: 'service_unavailable', desc: 'synthetic detail retry', data: null },
        });
      return json({
        item: failed,
        input: '{"title":"MySQL 架构","format":"native"}',
        output: '{"status":"needs_correction","diagnostics":[{"path":"table.columns","message":"表格缺少列定义"}]}',
        inputTruncated: false,
        outputTruncated: false,
      });
    }
    if (path.endsWith('/events')) {
      if (finished) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
      await gate;
      const frame = (sequence: number, kind: string, payload: unknown) =>
        `event: ${kind}\ndata: ${JSON.stringify({ schemaVersion: 2, conversationId: firstId, taskId, eventId: 'timeline-' + sequence, sequence, kind, payload })}\n\n`;
      return route.fulfill({
        contentType: 'text/event-stream',
        body:
          frame(1, 'activity', { executionItem: { ...corrected, status: 'completed', revision: 2 } }) +
          frame(2, 'result', { task: current() }),
      });
    }
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const progress = page
    .getByRole('group', { name: '执行步骤' })
    .locator('[data-slot="chain-of-thought-trigger"]')
    .first();
  const log = page.locator('[role="log"][aria-label="Agent 对话"]');
  const header = log.locator('[data-slot="chain-of-thought-trigger"]').first();
  const inlineTimeline = log.getByRole('list', { name: '执行时间线' });
  const inlineFailure = inlineTimeline.locator('[data-execution-record="failed-attempt"]');
  await expect(inlineFailure.locator('[data-slot="tool-trigger"]')).toHaveAttribute('aria-expanded', 'true');
  await inlineFailure.getByRole('button', { name: '重试', exact: true }).click();
  await expect(inlineFailure.locator('[data-slot="execution-raw-detail"] pre').last()).toContainText('table.columns');
  await expect(progress).toHaveAttribute('aria-expanded', 'true');
  await progress.click();
  await expect(progress).toHaveAttribute('aria-expanded', 'false');
  await progress.scrollIntoViewIfNeeded();
  const anchorY = (await header.boundingBox())!.y;
  await progress.click();
  await expect(inlineTimeline.locator('[data-slot="tool"]').first()).toBeVisible();
  await expect(inlineTimeline.locator('[data-execution-record]')).toHaveCount(16);
  await expect(inlineTimeline.getByText(narration.preview)).toBeVisible();
  await expect(log.locator('[data-slot="reasoning"]')).toHaveCount(0);
  await expect(log.getByRole('list', { name: '操作摘要' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeInViewport();
  await expect.poll(async () => Math.abs((await header.boundingBox())!.y - anchorY)).toBeLessThanOrEqual(2);
  const openRecord = page.getByRole('button', { name: '查看完整记录' });
  await openRecord.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/agent-progress-summary.png` });
  await openRecord.click();
  const record = page.getByRole('dialog', { name: '完整执行记录' });
  const timeline = record.getByRole('region', { name: '执行时间线' });
  const firstRecent = record.locator('[data-execution-record="routine-12"]');
  await expect(firstRecent).toBeInViewport();
  await record.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const firstRecentY = (await firstRecent.boundingBox())!.y;
  const outerScroll = await log.evaluate(el => el.scrollTop);
  await page.screenshot({ path: `${shots}/agent-progress-pagination.png` });
  await record.getByRole('button', { name: '查看更早步骤' }).click();
  await expect(record.getByRole('alert')).toHaveText('其余步骤未能加载。');
  await expect(firstRecent).toBeInViewport();
  await record.getByRole('button', { name: '重试' }).click();
  await expect(record.locator('[data-execution-record="routine-0"]')).toBeAttached();
  await expect(record.getByRole('button', { name: '查看更早步骤' })).toHaveCount(0);
  await expect.poll(async () => Math.abs((await firstRecent.boundingBox())!.y - firstRecentY)).toBeLessThanOrEqual(2);
  await expect.poll(() => log.evaluate(el => el.scrollTop)).toBe(outerScroll);
  await expect(record.locator('[data-execution-record]')).toHaveCount(28);
  expect(await timeline.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(firstRecent.locator('[data-slot="command-pill"]')).toHaveCount(0);
  await firstRecent.getByRole('button', { expanded: false }).first().click();
  const terminalResult = firstRecent.locator('[data-slot="execution-raw-detail"] pre').last();
  await expect(terminalResult).toContainText('synthetic output');
  await expect(terminalResult).toContainText('exitCode');
  await firstRecent.getByText('终端输出', { exact: true }).click();
  await expect(firstRecent.locator('[data-detail-view="terminal"]')).toContainText('synthetic output');
  await expect(record.getByText(narration.preview)).toBeVisible();
  await expect(page.getByText('旧说明不会拼进正文。')).toHaveCount(0);
  const correction = record.locator('[data-execution-record="failed-attempt"]');
  await expect(correction.locator('[data-slot="tool-trigger"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(correction.getByRole('heading', { name: '参数', exact: true })).toBeVisible();
  await expect(correction.getByRole('heading', { name: '错误', exact: true })).toBeVisible();
  await expect(correction.locator('[data-slot="execution-raw-detail"] pre').last()).toContainText('table.columns');
  await correction.getByText('诊断详情', { exact: true }).click();
  await expect(correction.getByText('table.columns', { exact: true })).toBeVisible();
  await expect.poll(() => log.evaluate(el => el.scrollTop)).toBe(outerScroll);
  await page.screenshot({ path: `${shots}/agent-timeline-running.png` });
  finished = true;
  release();
  await expect(page.getByLabel('Agent 回答')).toHaveText('MySQL 架构图已准备好。');
  await expect(header).toContainText('已回复 · 8 分 35 秒');
  await expect(header).toHaveAttribute('aria-expanded', 'true');
  await expect(correction.locator('[data-slot="tool"]')).toHaveAttribute('data-status', 'error');
  await expect(page.getByText('已返回', { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(record).toHaveCSS('width', '375px');
  expect(await timeline.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: `${shots}/agent-timeline-mobile.png` });
  await page.keyboard.press('Escape');
  await expect(openRecord).toBeFocused();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeInViewport();
  await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'false');
});

test('Agent V2 continuous work: standalone status reply without task card, partial delivery results before gap banner, and versioned sourceRef badge', async ({
  page,
}) => {
  await fixture(page);
  const now = '2026-11-24T10:00:00Z';
  const later = '2026-11-24T10:01:00Z';
  const summaryBytes = new TextEncoder().encode('# 访谈纪要\n\n已整合前两份访谈核心结论。');
  const summaryDigest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', summaryBytes)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const summaryAssetId = '09040000-0000-4000-8000-000000000099';
  const sourceRef = {
    ref: {
      refType: 'output' as const,
      sourceTaskId: 'task-v2-partial',
      outputId: 'out-v2',
      version: 2,
      sha256: summaryDigest,
      relativePath: 'outputs/interview.md',
    },
    title: 'interview.md',
    versionLabel: 'v2',
    status: 'output',
    sourceTaskId: 'task-v2-partial',
    goalRevision: 1,
    touchedAt: now,
  };
  const partialTask = {
    id: 'task-v2-partial',
    conversationId: firstId,
    goal: '把三份访谈整理成纪要并生成对比表',
    goalRevision: 1,
    status: 'blocked',
    blocker: 'partial_delivery',
    canResume: true,
    modelId: 'fixture',
    plan: '',
    answer: '已整理完成访谈纪要，但对比表在渲染阶段受阻。',
    toolCalls: 2,
    modelRequests: 1,
    activeMillis: 3000,
    authorization: 1,
    materials: [],
    proposals: [],
    workspaceOutputs: [
      {
        id: 'out-v2',
        relativePath: 'outputs/interview.md',
        workspacePath: '/home/user/workspace/outputs/interview.md',
        fileName: 'interview.md',
        role: 'output',
        contentType: 'text/markdown',
        size: summaryBytes.byteLength,
        sha256: summaryDigest,
        assetId: summaryAssetId,
        sourceKind: 'explicit',
        version: 2,
        parentOutputId: 'out-v1',
        createdAt: now,
        updatedAt: now,
      },
    ],
    deliveries: [
      {
        deliveryId: 'del-summary',
        kind: 'output',
        label: 'interview.md',
        required: true,
        status: 'delivered',
        ref: sourceRef.ref,
        reason: null,
        nextAction: null,
        receiptOperationId: null,
      },
      {
        deliveryId: 'del-table',
        kind: 'output',
        label: '对比表',
        required: true,
        status: 'incomplete',
        ref: null,
        reason: 'output_missing',
        nextAction: 'publish_workspace_output',
        receiptOperationId: null,
      },
    ],
    sourceRef,
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  };
  const standaloneMessages = [
    {
      id: 'msg-q',
      conversationId: firstId,
      role: 'user',
      kind: 'user_input',
      content: '到哪了',
      action: 'status_query',
      linkedTaskId: null,
      targetTaskId: partialTask.id,
      targetGoalRevision: 1,
      references: [],
      usage: null,
      createdAt: later,
    },
    {
      id: 'msg-a',
      conversationId: firstId,
      role: 'assistant',
      kind: 'status_reply',
      content: '已完成《interview.md》v2 交付；对比表仍待补齐。',
      action: null,
      linkedTaskId: null,
      targetTaskId: partialTask.id,
      targetGoalRevision: 1,
      references: [sourceRef.ref],
      usage: null,
      createdAt: '2026-11-24T10:01:01Z',
    },
  ];
  await page.route('**/api/v1/assets/' + summaryAssetId + '/content', route =>
    route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.from(summaryBytes) }),
  );
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '连续工作验证', sequence: 3, attention: [] },
        messages: standaloneMessages,
        tasks: [partialTask],
        references: [sourceRef],
        sequence: 3,
      });
    if (path.endsWith('/workspace'))
      return json({
        taskId: partialTask.id,
        goalRevision: 1,
        sandbox: null,
        inputAssets: [],
        outputs: partialTask.workspaceOutputs,
        files: [],
        commands: [],
      });
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    return route.fallback();
  });

  await page.goto('/agent?c=' + firstId);
  const log = page.getByRole('log', { name: 'Agent 对话' });
  // Only 1 TaskRow for the actual task; standalone status query & reply render without TaskRow
  await expect(log.locator('article[data-row-key]')).toHaveCount(1);
  await expect(log.locator('[role="article"][data-standalone-message]')).toHaveCount(2);
  await expect(log.getByText('到哪了', { exact: true })).toBeVisible();
  await expect(log.getByText('已完成《interview.md》v2 交付；对比表仍待补齐。')).toBeVisible();

  // Versioned sourceRef badge renders and opens referenced artifact
  const badge = log.locator('[data-slot="source-ref-badge"]');
  await expect(badge).toContainText('基于《interview.md》v2');

  // Partial delivery shows openable delivered output FIRST, then crisp gap banner (never "这次还没有完成目标。")
  await expect(log.getByText('这次还没有完成目标。')).toHaveCount(0);
  const artifactCard = log.locator('[data-slot="artifact-entry-card"]').first();
  await expect(artifactCard).toContainText('interview.md');
  await expect(artifactCard).toContainText('v2');
  await expect(artifactCard).toContainText('已交付');
  const banner = log.locator('[data-slot="task-banner"]').first();
  const tableGap = banner.getByRole('listitem').filter({ hasText: '对比表' });
  await expect(tableGap).toContainText('未完成');
  await expect(tableGap).toContainText('尚未生成所需文件。');
  await expect(banner.getByRole('button', { name: '继续任务' })).toBeEnabled();
  await expect(banner).not.toContainText(/下一步|output_missing|publish_workspace_output/);
  await expect(page.getByText(/工作台/)).toHaveCount(0);

  await expect(log.getByRole('button', { name: /任务文件/ })).toHaveCount(0);
  await artifactCard.click();
  const pane = page.getByRole('region', { name: '产物预览' });
  await expect(pane.locator('header').first()).toContainText('interview.md');
  await expect(pane.locator('header').first()).toContainText('v2');
  await page.getByRole('button', { name: '收起产物预览', exact: true }).click();

  // A second composer can coexist on the page. Closing the narrow workspace must focus this conversation.
  await page.setViewportSize({ width: 540, height: 812 });
  await page.evaluate(() => {
    const otherComposer = document.createElement('textarea');
    otherComposer.setAttribute('aria-label', '给 Agent 发送消息');
    otherComposer.style.position = 'fixed';
    otherComposer.style.opacity = '0';
    document.body.prepend(otherComposer);
  });
  await badge.click();
  const workspace = page.getByRole('dialog', { name: /产物/ });
  await workspace.getByRole('button', { name: '更多产物操作' }).click();
  await page.getByRole('menuitem', { name: '基于此版继续修改' }).click();
  await expect(workspace).toBeHidden();
  const conversation = page.getByRole('region', { name: 'Agent 完整页' });
  await expect(conversation.getByLabel('已附加上下文')).toContainText('正在修改《interview.md》v2');
  await expect(conversation.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeFocused();
});

test('GitHub repository access and the subsequent issue approval appear in the same chat', async ({ page }) => {
  const { task } = await fixture(page);
  const id = 'task-' + firstId;
  const proposal = {
    id: 'p-access',
    taskId: id,
    kind: 'mcp_access',
    status: 'pending',
    digest: 'a'.repeat(64),
    summary: '访问仓库',
    targetId: '',
    goalRevision: 1,
    baseRevision: 0,
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const write = { ...proposal, id: 'p-write', kind: 'mcp_action', summary: '创建 Issue' };
  const connection = {
    id: 'c',
    name: 'GitHub',
    endpoint: 'https://api.githubcopilot.com/mcp/',
    profile: 'github',
    authMode: 'bearer',
    authorizationStatus: 'not_required',
    testedAt: '2026-12-01T00:00:00Z',
    tools: [],
  };
  const decisions: string[] = [];
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '仓库任务', sequence: 0 },
        messages: [],
        references: [],
        sequence: 0,
        tasks: [
          {
            ...task(firstId),
            id,
            status: 'waiting_confirmation',
            goal: '先查询仓库并创建 Issue',
            proposals: decisions.length ? [{ ...proposal, status: 'applied' }, write] : [proposal],
          },
        ],
      });
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    if (path.endsWith('/connection-options')) return json([{ profile: 'github', oauthAvailable: false }]);
    if (path.endsWith('/connections')) return json([connection]);
    if (path.endsWith('/authorize-mcp')) {
      expect(route.request().postDataJSON()).toMatchObject({
        resource: 'org/test',
        digest: proposal.digest,
        connectionId: 'c',
      });
      decisions.push('grant');
      return json({ ...proposal, status: 'applied' });
    }
    if (path.endsWith('/p-access'))
      return json({
        proposal: { ...proposal, status: decisions.length ? 'applied' : 'pending' },
        mcpAccess: { service: 'github', reason: '查询仓库并准备 Issue', suggestedResource: 'org/test' },
        warnings: [],
        changedBlockIds: [],
      });
    if (path.endsWith('/p-write'))
      return json({
        proposal: write,
        beforeTitle: 'GitHub / issue_write',
        beforeMarkdown: '风险：content',
        afterTitle: '批准后的完整参数',
        afterMarkdown: JSON.stringify({ owner: 'org', repo: 'test', title: '验收 Issue', body: '测试正文' }),
        warnings: [],
        changedBlockIds: [],
      });
    if (path.endsWith('/p-write/confirm')) {
      decisions.push('write');
      return json({ ...write, status: 'executing' });
    }
    return route.fallback();
  });
  await page.goto('/agent?c=' + firstId);
  const access = page.getByRole('region', { name: '服务访问授权' });
  await expect(access.getByLabel('允许访问的仓库')).toHaveValue('org/test');
  expect(decisions).toEqual([]);
  await access.getByRole('button', { name: '授权并继续' }).click();
  const action = page.getByRole('region', { name: '服务操作提案' });
  await expect(action.getByText('验收 Issue', { exact: true })).toBeVisible();
  expect(decisions).toEqual(['grant']);
  await action.getByRole('button', { name: '确认执行' }).click();
  await expect.poll(() => decisions).toEqual(['grant', 'write']);
});

test('conversation schedule receipts follow the creating task and support versioned changes', async ({ page }) => {
  const { task, conversations } = await fixture(page);
  const path = `**/api/v1/agent/conversations/${firstId}/schedules`;
  let schedule: BackendComponents['schemas']['AgentSchedule'] = {
    id: 'weekly',
    createdByTaskId: 'task-' + firstId,
    instruction: '仓库版本周报',
    type: 'cron',
    cron: '0 18 * * 5',
    runAt: null,
    timeZone: 'Asia/Shanghai',
    nextRunAt: '2026-12-04T10:00:00Z',
    status: 'active',
    version: 1,
  };
  const changes: unknown[] = [];
  await page.route(`**/api/v1/agent/conversations/${firstId}/snapshot`, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          sequence: 0,
          messages: [],
          references: [],
          conversation: conversations[0],
          tasks: [
            {
              ...task(firstId),
              goal: '每周五下午六点整理这个仓库本周的版本更新，发在这里。',
              answer: '我会在这条对话里发周报，汇总新版本、主要改动和发布链接。',
            },
            { ...task(firstId), id: 'other', goal: '另一条独立消息' },
          ],
        },
      },
    }),
  );
  await page.route(path, route => route.fulfill({ json: { code: 'success', desc: '', data: [schedule] } }));
  await page.route(path + '/weekly/changes', route => {
    const input = route.request().postDataJSON();
    expect(route.request().method()).toBe('POST');
    expect(input.expectedVersion).toBe(schedule.version);
    changes.push(input);
    schedule = {
      ...schedule,
      ...(input.action === 'edit'
        ? {
            instruction: input.instruction,
            type: input.type,
            runAt: input.runAt,
            cron: input.cron,
            timeZone: input.timeZone,
          }
        : { status: input.action === 'pause' ? 'paused' : input.action === 'resume' ? 'active' : 'cancelled' }),
      version: schedule.version + 1,
    };
    return route.fulfill({ json: { code: 'success', desc: '', data: schedule } });
  });
  await agentPage(page);
  const receipt = page
    .getByRole('article', { name: '任务：每周五下午六点整理这个仓库本周的版本更新，发在这里。' })
    .getByRole('region', { name: '定时任务' });
  await expect(receipt).toContainText('仓库版本周报');
  await expect(receipt).toContainText('每周五 18:00');
  await expect(receipt).toContainText('上海时间');
  await expect(receipt).toContainText('下次执行');
  if (process.env.SCHEDULE_WEB_SCREENSHOT && test.info().project.name === 'chromium') {
    await page
      .getByRole('article', { name: '任务：每周五下午六点整理这个仓库本周的版本更新，发在这里。' })
      .screenshot({ path: process.env.SCHEDULE_WEB_SCREENSHOT });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(
    page.getByRole('article', { name: '任务：另一条独立消息' }).getByRole('region', { name: '定时任务' }),
  ).toHaveCount(0);
  const edit = receipt.getByRole('button', { name: '编辑' });
  const dialog = page.getByRole('dialog', { name: '编辑定时任务' });
  await edit.click();
  await dialog.getByLabel('任务指令').fill('新版周报');
  await dialog.getByLabel('Cron 表达式').fill('30 19 * * 5');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(receipt).toContainText('新版周报');
  await expect(receipt).toContainText('每周五 19:30');
  await edit.click();
  await dialog.getByLabel('执行方式').selectOption('once');
  await dialog.getByLabel('执行时间').fill('2099-12-05T09:30');
  await dialog.getByLabel('时区').fill('Asia/Tokyo');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(changes.at(-1)).toEqual({
    action: 'edit',
    expectedVersion: 2,
    type: 'once',
    timeZone: 'Asia/Tokyo',
    runAt: '2099-12-05T00:30:00.000Z',
    cron: null,
    instruction: '新版周报',
  });
  await edit.click();
  await dialog.getByRole('button', { name: '暂停计划' }).click();
  await expect(receipt).toContainText('已暂停');
  await edit.click();
  await dialog.getByRole('button', { name: '恢复计划' }).click();
  await expect(receipt).toContainText('已安排');
  await edit.click();
  await dialog.getByRole('button', { name: '取消计划', exact: true }).click();
  await dialog.getByRole('button', { name: '确认取消计划' }).click();
  await expect(receipt).toContainText('已取消');
  await expect(edit).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: '05-02 最近对话' }).click();
  await expect(page.getByRole('heading', { name: '05-02 最近对话' })).toBeVisible();
  await expect(page.getByRole('region', { name: '定时任务' })).toHaveCount(0);
});

test('conversation schedule reloads a conflicting edit before another save', async ({ page }) => {
  await fixture(page);
  const path = `**/api/v1/agent/conversations/${firstId}/schedules`;
  const schedule = {
    id: 'weekly',
    createdByTaskId: 'task-' + firstId,
    instruction: '旧指令',
    type: 'cron',
    cron: '0 10 * * *',
    runAt: null,
    timeZone: 'UTC',
    status: 'active',
    nextRunAt: '2099-12-04T10:00:00Z',
    version: 1,
  };
  let attempts = 0;
  await page.route(path, route => route.fulfill({ json: { code: 'success', desc: '', data: [schedule] } }));
  await page.route(path + '/weekly/changes', route => {
    const input = route.request().postDataJSON();
    expect(input.expectedVersion).toBe(schedule.version);
    attempts++;
    if (attempts === 1) {
      schedule.instruction = '另一个设备已修改';
      schedule.version++;
      return route.fulfill({ status: 409, json: { code: 'conflict', desc: '计划已更新。', data: null } });
    }
    schedule.instruction = input.instruction;
    schedule.version++;
    return route.fulfill({ json: { code: 'success', desc: '', data: schedule } });
  });
  await agentPage(page);
  const receipt = page.getByRole('region', { name: '定时任务' });
  await receipt.getByRole('button', { name: '编辑' }).click();
  const dialog = page.getByRole('dialog', { name: '编辑定时任务' });
  await dialog.getByLabel('任务指令').fill('草稿指令');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByLabel('任务指令')).toHaveValue('草稿指令');
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '载入最新版本' }).click();
  await expect(dialog.getByLabel('任务指令')).toHaveValue('另一个设备已修改');
  await dialog.getByLabel('任务指令').fill('确认后的指令');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(receipt).toContainText('确认后的指令');
  expect(attempts).toBe(2);
});

test('conversation schedule changes arrive from the tool and another device while an edit is open', async ({
  page,
}) => {
  await fixture(page, true);
  const path = `**/api/v1/agent/conversations/${firstId}`;
  const schedule = {
    id: 'created',
    createdByTaskId: 'task-' + firstId,
    instruction: '跟进测试版本',
    type: 'cron',
    cron: '0 8 * * *',
    runAt: null,
    timeZone: 'Asia/Shanghai',
    status: 'active',
    nextRunAt: '2099-12-04T00:00:00Z',
    version: 1,
  };
  let created = false;
  let initialRead!: () => void;
  let toolFinished!: () => void;
  let otherDeviceSaved!: () => void;
  const firstRead = new Promise<void>(resolve => {
    initialRead = resolve;
  });
  const firstChange = new Promise<void>(resolve => {
    toolFinished = resolve;
  });
  const secondChange = new Promise<void>(resolve => {
    otherDeviceSaved = resolve;
  });
  await page.route(path + '/schedules', async route => {
    await route.fulfill({ json: { code: 'success', desc: '', data: created ? [schedule] : [] } });
    initialRead();
  });
  await page.route(path + '/events*', async route => {
    const cursor = Number(new URL(route.request().url()).searchParams.get('after'));
    if (cursor >= 2) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    await (cursor === 0 ? firstChange : secondChange);
    const event = {
      schemaVersion: 2,
      conversationId: firstId,
      eventId: 'schedule-' + cursor,
      taskId: null,
      sequence: cursor + 1,
      occurredAt: new Date().toISOString(),
      kind: 'schedule_changed',
      payload: {},
    };
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'event: schedule_changed\ndata: ' + JSON.stringify(event) + '\n\n',
    });
  });
  await agentPage(page);
  await firstRead;
  const receipt = page.getByRole('region', { name: '定时任务' });
  await expect(receipt).toHaveCount(0);
  created = true;
  toolFinished();
  await expect(receipt).toContainText('跟进测试版本');
  await receipt.getByRole('button', { name: '编辑' }).click();
  const dialog = page.getByRole('dialog', { name: '编辑定时任务' });
  await dialog.getByLabel('任务指令').fill('尚未保存的内容');
  schedule.instruction = '另一台设备已编辑';
  schedule.version++;
  otherDeviceSaved();
  await expect(dialog.getByRole('button', { name: '载入最新版本' })).toBeVisible();
  await expect(dialog.getByLabel('任务指令')).toHaveValue('尚未保存的内容');
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '载入最新版本' }).click();
  await expect(dialog.getByLabel('任务指令')).toHaveValue('另一台设备已编辑');
});

test('conversation schedule preserves a reopened draft when a previous save returns late', async ({ page }) => {
  await fixture(page);
  const path = `**/api/v1/agent/conversations/${firstId}/schedules`;
  const schedule = {
    id: 'weekly',
    createdByTaskId: 'task-' + firstId,
    instruction: '旧指令',
    type: 'cron',
    cron: '0 10 * * *',
    runAt: null,
    timeZone: 'UTC',
    status: 'active',
    nextRunAt: '2099-12-04T10:00:00Z',
    version: 1,
  };
  let release!: () => void;
  const ready = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(path, route => route.fulfill({ json: { code: 'success', desc: '', data: [schedule] } }));
  await page.route(path + '/weekly/changes', async route => {
    const input = route.request().postDataJSON();
    await ready;
    schedule.instruction = input.instruction;
    schedule.version++;
    return route.fulfill({ json: { code: 'success', desc: '', data: schedule } });
  });
  await agentPage(page);
  const receipt = page.getByRole('region', { name: '定时任务' });
  const edit = receipt.getByRole('button', { name: '编辑' });
  const dialog = page.getByRole('dialog', { name: '编辑定时任务' });
  await edit.click();
  await dialog.getByLabel('任务指令').fill('第一次保存');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await edit.click();
  await dialog.getByLabel('任务指令').fill('重新打开后输入的草稿');
  release();
  await expect(dialog.getByRole('button', { name: '载入最新版本' })).toBeVisible();
  await expect(dialog.getByLabel('任务指令')).toHaveValue('重新打开后输入的草稿');
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(receipt).toContainText('第一次保存');
});

test('conversation schedule explains a system pause and offers recovery for the correct reason', async ({ page }) => {
  await fixture(page);
  const path = `**/api/v1/agent/conversations/${firstId}/schedules`;
  const base = {
    createdByTaskId: 'task-' + firstId,
    type: 'cron',
    cron: '0 10 * * *',
    runAt: null,
    timeZone: 'UTC',
    status: 'paused',
    nextRunAt: null,
    version: 2,
  };
  await page.route(path, route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: [
          { ...base, id: 'full', instruction: '会话周报', pauseReason: 'conversation_full' },
          { ...base, id: 'expired', instruction: '阅读摘要', pauseReason: 'session_expired' },
          {
            ...base,
            id: 'fired',
            instruction: '检查发布记录',
            type: 'once',
            cron: null,
            status: 'completed',
            runAt: '2026-12-04T10:00:00Z',
          },
        ],
      },
    }),
  );
  await agentPage(page);
  const receipts = page.getByRole('region', { name: '定时任务' });
  const full = receipts.filter({ hasText: '会话周报' });
  const expired = receipts.filter({ hasText: '阅读摘要' });
  const fired = receipts.filter({ hasText: '检查发布记录' });
  await expect(fired).toContainText('已触发');
  await expect(fired.getByRole('button', { name: '编辑' })).toHaveCount(0);
  await expect(full).toContainText('会话已满');
  await expect(expired).toContainText('登录已失效');
  const dialog = page.getByRole('dialog', { name: '编辑定时任务' });
  await full.getByRole('button', { name: '编辑' }).click();
  await expect(dialog.getByRole('button', { name: '恢复计划' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '取消计划' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expired.getByRole('button', { name: '编辑' }).click();
  await expect(dialog.getByRole('button', { name: '恢复计划' })).toBeEnabled();
});

for (const width of [1280, 390]) {
  test.describe(`${width}px fork menu`, () => {
    const touch = width === 390;
    test.use({ hasTouch: touch, viewport: { width, height: 850 } });
    test('forks a settled answer and restores the original draft on back', async ({ page }) => {
      const { conversations, task } = await fixture(page);
      const child = { ...conversations[0]!, id: newId, title: '阅读笔记的分支' };
      const sourceTask = task(firstId);
      const requests: Record<string, unknown>[] = [];
      await page.route(`**/conversations/${firstId}/forks`, async route => {
        requests.push(route.request().postDataJSON());
        if (requests.length === 1) {
          conversations.unshift(child);
          return route.abort();
        }
        return route.fulfill({ json: { code: 'success', desc: '', data: child } });
      });
      await page.route(`**/conversations/${newId}/snapshot`, route =>
        route.fulfill({
          json: {
            code: 'success',
            desc: '',
            data: {
              conversation: child,
              sequence: 2,
              tasks: [],
              references: [],
              messages: [
                { role: 'user', content: sourceTask.goal },
                { role: 'assistant', content: sourceTask.answer },
              ].map(message => ({
                ...message,
                id: `copy-${message.role}`,
                conversationId: newId,
                kind: 'fork_history',
                references: [],
                createdAt: child.createdAt,
              })),
            },
          },
        }),
      );
      await agentPage(page);
      const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
      await input.fill('留在原对话的草稿');
      const source = page.getByRole('article', { name: /任务：请整理/ });
      const menu = source.getByRole('button', { name: '消息操作' }).last();
      const forkAnswer = async () => {
        const item = page.getByRole('menuitem', { name: '从这里另开对话' });
        if (touch) {
          await menu.tap();
          await item.tap();
        } else {
          await source.getByLabel('Agent 回答').hover();
          await menu.click();
          await item.click();
        }
      };
      await forkAnswer();
      await expect(page.getByRole('alert').filter({ hasText: /未能另开对话/ })).toBeVisible();
      await expect(input).toHaveValue('留在原对话的草稿');
      await page.reload();
      await forkAnswer();
      await expect(page).toHaveURL(new RegExp('c=' + newId));
      await expect(page.getByRole('heading', { name: child.title, exact: true })).toBeVisible();
      await expect(page.locator('[data-message-kind="fork_history"]')).toHaveCount(2);
      await expect(page.getByRole('button', { name: '执行详情' })).toHaveCount(0);
      await expect(input).toHaveValue('');
      expect(requests).toHaveLength(2);
      expect(requests[0]).toEqual({
        operationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        anchor: { kind: 'task_answer', id: sourceTask.id, goalRevision: 1 },
      });
      expect(requests[1]).toEqual(requests[0]);
      if (touch) await page.getByRole('button', { name: '会话历史' }).tap();
      await expect(
        page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: child.title }),
      ).toBeVisible();
      if (touch) await page.keyboard.press('Escape');
      await page.goBack();
      await expect(page).toHaveURL(new RegExp('c=' + firstId));
      await expect(input).toHaveValue('留在原对话的草稿');
    });
  });
}

test.describe('触屏首页', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  test('首次进入和恢复草稿时等待点按输入框，可直接发送', async ({ page }) => {
    const { submissions, creates } = await fixture(page);
    await page.goto('/agent');
    const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
    await expect(input).toBeInViewport();
    await expect(input).not.toBeFocused();
    await expect(page.getByRole('button', { name: '会话历史' })).toBeInViewport();
    await expect(page.getByRole('button', { name: '定时任务', exact: true })).toBeInViewport();
    await input.tap();
    await input.fill('请整理本周讨论');
    await page.reload();
    await expect(input).toHaveValue('请整理本周讨论');
    await expect(input).not.toBeFocused();
    await page.screenshot({ path: `${shots}/web-home-touch.png`, animations: 'disabled' });
    await page.getByRole('button', { name: '发送', exact: true }).tap();
    await expect.poll(() => submissions.length).toBe(1);
    expect(submissions[0]?.content).toBe('请整理本周讨论');
    expect(creates()).toBe(1);
  });
});

test('Agent 首页保留草稿和运行，定时任务分页可定位原回执与单次运行', async ({ page }) => {
  const { task, stops, creates, conversations } = await fixture(page, true);
  const creator = task(firstId);
  const schedule = {
    id: 'weekly-1',
    createdByTaskId: creator.id,
    conversationId: firstId,
    conversationTitle: conversations[0]!.title,
    instruction: '整理本周公开资料',
    type: 'cron',
    status: 'active',
    cron: '0 9 * * 1',
    timeZone: 'Asia/Shanghai',
    nextRunAt: '2099-01-05T01:00:00Z',
    runAt: null,
    version: 1,
  };
  const run = { id: 'run-weekly', goal: '生成本周摘要' };
  await page.route('**/agent/schedules?*', route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          page,
          pageSize: 20,
          total: 21,
          items: [{ ...schedule, instruction: page === 2 ? '第 21 个计划' : schedule.instruction }],
        },
      },
    });
  });
  await page.route('**/agent/schedules/runs?*', route => {
    expect(new URL(route.request().url()).searchParams.get('scheduleId')).toBe(schedule.id);
    return route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          page: 1,
          pageSize: 20,
          total: 1,
          items: [
            {
              scheduleId: schedule.id,
              createdByTaskId: creator.id,
              conversationId: firstId,
              conversationTitle: schedule.conversationTitle,
              taskId: run.id,
              instruction: run.goal,
              scheduledFor: '2026-11-30T01:00:00Z',
              status: 'completed',
              resultSummary: '本次收录三项更新。',
            },
          ],
        },
      },
    });
  });
  await page.route('**/conversations/' + firstId + '/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: conversations[0],
          sequence: 0,
          messages: [],
          references: [],
          tasks: [
            {
              ...creator,
              workspaceOutputs: [
                {
                  id: 'out-summary',
                  assetId: 'asset-summary',
                  fileName: 'brief.txt',
                  relativePath: 'brief.txt',
                  workspacePath: '/home/user/brief.txt',
                  role: 'output',
                  version: 1,
                  contentType: 'text/plain',
                  size: 20,
                  sha256: 'a'.repeat(64),
                  sourceKind: 'explicit',
                },
              ],
            },
            { ...creator, ...run, status: 'completed' },
          ],
        },
      },
    }),
  );
  await page.route('**/tasks/*/workspace', route =>
    route.fulfill({ json: { code: 'success', desc: '', data: { files: [], commands: [] } } }),
  );
  await page.route('**/api/v1/assets/asset-summary/content', route =>
    route.fulfill({ contentType: 'text/plain', body: '摘要' }),
  );
  await page.route('**/conversations/' + firstId + '/schedules', route =>
    route.fulfill({ json: { code: 'success', desc: '', data: [schedule] } }),
  );
  await agentPage(page);
  await page.getByRole('button', { name: '打开产物预览', exact: true }).click();
  await expect(page.getByRole('button', { name: '收起产物预览' })).toBeVisible();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('留在原会话的草稿');
  const home = page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: 'Agent' });
  await home.click();
  await expect(page.getByRole('heading', { name: 'Agent 首页' })).toBeVisible();
  await expect(input).toBeFocused();
  await page.keyboard.insertText('新对话草稿');
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('新对话草稿');
  await home.click();
  await page.reload();
  await expect(input).toHaveValue('新对话草稿');
  await expect(input).toBeFocused();
  await page.screenshot({ path: `${shots}/web-home-draft.png`, animations: 'disabled' });
  await page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: '定时任务' }).click();
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.getByText('第 21 个计划')).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: '查看运行记录' }).click();
  await expect(page.getByText('本次收录三项更新。')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '定位本次运行' }).click();
  await expect(page.locator('[data-row-key="run-weekly"]')).toBeFocused();
  await expect(input).toHaveValue('留在原会话的草稿');
  await page.goBack();
  await page.getByRole('button', { name: /原会话/ }).click();
  await expect(page.locator('[data-row-key="task-' + firstId + '"]')).toBeFocused();
  await expect(page.getByRole('link', { name: '查看运行记录' })).toBeVisible();
  expect(stops()).toBe(0);
  expect(creates()).toBe(0);
});

test('用户主动附带的文章随发送、排队和历史保留，回答只列已用来源', async ({ page }) => {
  const { task, conversations } = await fixture(page, true);
  const material = {
    id: 'source-verified',
    documentId,
    revision: 2,
    title,
    characters: 120,
    readCharacters: 50,
    byteSize: 120,
    sha256: 'a'.repeat(64),
  };
  const question = '请核对这篇文章的结论';
  const reference = {
    purpose: 'context',
    ref: { refType: 'document', documentId, revision: 2 },
    title,
    versionLabel: '修订 v2',
  };
  const now = new Date().toISOString();
  let operation: string | null = null;
  let completed = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const userMessage = () => ({
    id: 'msg-attachment',
    operationId: operation,
    role: 'user',
    kind: 'user_input',
    conversationId: firstId,
    content: question,
    action: 'new_task',
    linkedTaskId: 'sent-task',
    sentReferences: [reference],
    references: [],
    createdAt: now,
  });
  const queued = () => ({
    ...task(firstId),
    id: 'sent-task',
    goal: question,
    triggerMessageId: 'msg-attachment',
    status: completed ? 'completed' : 'queued',
    canManageQueuedTask: true,
    materials: [material, { ...material, id: 'candidate', title: '只出现在候选列表' }],
    answer: completed ? '该结论成立。[依据](dontskb-material:source-verified)' : null,
    usedSources: completed ? [{ sourceTaskId: 'other-material-task', material }] : [],
  });
  await page.route('**/conversations/' + firstId + '/snapshot', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          conversation: conversations[0],
          sequence: operation ? 1 : 0,
          references: [],
          tasks: [task(firstId), ...(operation ? [queued()] : [])],
          messages: operation
            ? [
                userMessage(),
                ...(completed
                  ? [
                      {
                        ...userMessage(),
                        id: 'independent',
                        operationId: 'separate',
                        content: '单独的编辑请求',
                        linkedTaskId: null,
                        sentReferences: [{ ...reference, purpose: 'edit_target' }],
                      },
                    ]
                  : []),
              ]
            : [],
        },
      },
    }),
  );
  await page.route('**/conversations/' + firstId + '/messages', async route => {
    const input = route.request().postDataJSON();
    expect(input.contextRefs).toEqual([{ refType: 'document', documentId, revision: 0 }]);
    await gate;
    operation = input.operationId;
    await route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          resolution: 'task_created',
          task: queued(),
          userMessage: userMessage(),
          assistantMessage: null,
          sequence: 1,
        },
      },
    });
  });
  await agentPage(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  const attach = async () => {
    await input.fill('@笔记');
    await page.getByRole('option', { name: new RegExp(title) }).click();
  };
  await attach();
  await page.getByRole('button', { name: '移除上下文 ' + title }).click();
  await expect(page.getByRole('link', { name: '查看当前文章 ' + title })).toHaveCount(0);
  await attach();
  await input.fill(question);
  await input.press('Enter');
  const pending = page.getByLabel('随消息发送的引用').getByRole('link', { name: new RegExp(title) });
  await expect(pending).toHaveAttribute('href', '/documents/' + documentId);
  release();
  const queue = page.getByRole('region', { name: '待处理任务' });
  await expect(queue.getByRole('link', { name: /我附带的文章.*修订 v2/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /本回答引用了.*份来源/ })).toHaveCount(0);
  completed = true;
  await page.reload();
  const row = page.locator('[data-row-key="sent-task"]');
  await expect(row.getByRole('link', { name: /我附带的文章.*修订 v2/ })).toBeVisible();
  await expect(
    page.locator('[data-standalone-message="independent"]').getByRole('link', { name: /要修改的文章/ }),
  ).toBeVisible();
  await row.getByRole('button', { name: /本回答引用了 1 份来源/ }).click();
  const sources = row.getByRole('region', { name: '来源' });
  await expect(sources).not.toContainText('只出现在候选列表');
  await page.route('**/tasks/other-material-task/materials/source-verified?*', route =>
    route.fulfill({
      json: { code: 'success', desc: '', data: { material, offset: 0, text: '本次回答使用的冻结摘录。' } },
    }),
  );
  await expect(sources).toContainText('修订 v2');
  await expect(row.locator('[data-part="tile"]')).toHaveText('');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('link', { name: /要修改的文章/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/agent-sent-and-used-articles.png`, animations: 'disabled' });
  await sources.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByRole('dialog')).toContainText('本次回答使用的冻结摘录。');
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
  await page.route('**/api/v1/documents/' + documentId, route =>
    route.fulfill({ status: 403, json: { code: 'forbidden', desc: '没有访问权限', data: null } }),
  );
  await row.getByRole('link', { name: /我附带的文章/ }).click();
  await expect(page.getByRole('dialog')).toContainText('你没有权限查看此页面。');
  await page.getByRole('button', { name: '关闭预览' }).click();
  await expect(row.getByRole('link', { name: /我附带的文章/ })).toContainText(title);
  await page.route('**/api/v1/documents/' + documentId, route =>
    route.fulfill({ status: 404, json: { code: 'not_found', desc: '不存在', data: null } }),
  );
  await row.getByRole('link', { name: /我附带的文章/ }).click();
  await expect(page.getByRole('dialog')).toContainText('此页面已删除或你没有访问权限。');
});

test.describe('定时运行的发送人和时间', () => {
  test.use({ timezoneId: 'Asia/Shanghai' });
  test('有服务端关联才呈现系统事件，历史目标同名也不合并', async ({ page }) => {
    const { task, conversations } = await fixture(page);
    const base = task(firstId);
    const at = '2026-12-02T11:32:00Z';
    const goal = '整理公开资料摘要';
    const trigger = { scheduleId: 'weekly', createdByTaskId: base.id, scheduledFor: at, instruction: goal };
    const plan = {
      id: trigger.scheduleId,
      createdByTaskId: base.id,
      instruction: '下周的新指令',
      type: 'once',
      timeZone: 'UTC',
      runAt: at,
      nextRunAt: null,
      status: 'completed',
      version: 2,
    };
    const message = (id: string, taskId: string) => ({
      id,
      linkedTaskId: taskId,
      role: 'user',
      kind: 'user_input',
      action: 'new_task',
      content: goal,
      conversationId: firstId,
      references: [],
      createdAt: at,
    });
    await page.route('**/conversations/' + firstId + '/schedules', route =>
      route.fulfill({ json: { code: 'success', desc: '', data: [plan] } }),
    );
    await page.route('**/conversations/' + firstId + '/snapshot', route =>
      route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            conversation: conversations[0],
            sequence: 0,
            references: [],
            messages: [
              { ...message('inherited-run', 'unused'), role: 'system', kind: 'fork_history', linkedTaskId: null },
              message('old-trigger', 'legacy-run'),
              message('user-trigger', 'manual'),
            ],
            tasks: [
              { ...base, createdAt: '2026-12-01T11:00:00Z' },
              { ...base, id: 'manual', createdAt: at, goal, triggerMessageId: 'user-trigger' },
              { ...base, id: 'old-goal', createdAt: at, goal },
              {
                ...base,
                id: 'legacy-run',
                createdAt: at,
                goal,
                triggerMessageId: 'old-trigger',
                scheduleTrigger: trigger,
              },
              { ...base, id: 'run', createdAt: at, goal, scheduleTrigger: trigger },
            ],
          },
        },
      }),
    );
    await page.goto('/agent?' + new URLSearchParams({ c: firstId, task: 'run' }));
    const row = page.locator('[data-row-key=run]');
    await expect(row).toBeFocused();
    const receipt = page.getByRole('region', { name: '定时任务', exact: true });
    await expect(receipt).toContainText('19:32 · Asia/Shanghai');
    await expect(receipt).toContainText('计划时区 UTC');
    await expect(page.locator('[data-row-key="' + base.id + '"]')).toContainText('已创建定时计划');
    await expect(page.locator('[data-row-key=manual] [data-from=user]')).toContainText(goal);
    await expect(page.locator('[data-row-key=old-goal]')).toContainText('任务目标');
    await expect(page.locator('[data-row-key=legacy-run] [data-from=user]')).toHaveCount(0);
    await expect(page.locator('[data-standalone-message=old-trigger]')).toHaveCount(0);
    const inherited = page.locator('[data-standalone-message=inherited-run]');
    await expect(inherited).toHaveAttribute('data-from', 'system');
    await expect(inherited).toContainText('定时任务已触发');
    await expect(inherited.getByRole('link')).toHaveCount(0);
    await expect(inherited.getByRole('button', { name: '查看本次运行' })).toHaveCount(0);
    await expect(inherited.getByRole('button', { name: '消息操作' })).toHaveCount(1);
    await expect(page.getByRole('region', { name: '定时任务已触发' })).toHaveCount(2);
    const event = row.getByRole('region', { name: '定时任务已触发' });
    await expect(event).toContainText('整理公开资料摘要');
    await expect(event).toContainText('19:32 · Asia/Shanghai');
    await expect(event).not.toContainText('下周的新指令');
    await page.setViewportSize({ width: 390, height: 844 });
    await event.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/agent-schedule-event-390.png` });
    await event.getByRole('button', { name: '查看本次运行' }).click();
    const detail = page.getByRole('dialog', { name: '本次定时运行' });
    await expect(detail).toContainText('已完成');
    await expect(detail.getByRole('link', { name: '计划运行记录' })).toHaveAttribute(
      'href',
      '/agent?view=runs&schedule=weekly',
    );
    await detail.getByRole('link', { name: '查看原会话计划' }).click();
    await expect(page.locator('[data-row-key="' + base.id + '"]')).toBeFocused();
  });

  test('delegated subagents render compact cards, fetch details strictly on demand, jump to frozen materials, cancel single child, and prefill retry/follow-up', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    const { conversations, task } = await fixture(page, true);
    const parentTask = task(firstId);
    const now = new Date().toISOString();
    const delegatedTasks = [
      {
        id: 'child-1',
        role: '知识调研',
        goal: '读取《架构演进笔记》全文并抽读参考文档',
        status: 'running',
        currentActivity: 'read_document · 第 2/3 页',
        iterationCount: 4,
        maxIterations: 12,
        toolCallCount: 3,
        traceVersion: 2,
        startedAt: new Date(Date.now() - 34_000).toISOString(),
      },
      {
        id: 'child-2',
        role: '协议对照',
        goal: '通读《接口设计稿》并对照协议篇 a8',
        status: 'failed',
        errorCode: 'timeout',
        errorMessage: '已保留前 2 份冻结材料，点开查看原因',
        iterationCount: 3,
        maxIterations: 12,
        toolCallCount: 2,
        durationMs: 180_000,
        traceVersion: 4,
      },
      {
        id: 'child-3',
        role: '内容审阅',
        goal: '以 8 年一线工程视角严格审阅第 01 篇博客',
        status: 'succeeded',
        summary: '输出 6 条审阅建议，点击右侧查看全文',
        iterationCount: 1,
        maxIterations: 12,
        toolCallCount: 1,
        durationMs: 26_000,
        truncated: true,
        fullResultChars: 1680,
        traceVersion: 3,
      },
    ];
    const material = {
      id: 'mat-arch-12',
      title: '架构演进笔记',
      documentId,
      captureId: null,
      externalSource: null,
      revision: 12,
      characters: 12000,
      byteSize: 24000,
      sha256: 'a'.repeat(64),
      readCharacters: 120,
    };

    const detailCalls: string[] = [];
    const cancelCalls: string[] = [];

    await page.route(`**/api/v1/agent/conversations/${firstId}/snapshot`, route =>
      route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            conversation: conversations[0],
            sequence: 1,
            references: [],
            messages: [],
            tasks: [
              {
                ...parentTask,
                materials: [material],
                delegatedTasks,
              },
            ],
          },
        },
      }),
    );

    await page.route(`**/api/v1/agent/tasks/${parentTask.id}/delegated/*`, route => {
      const url = new URL(route.request().url());
      const childId = url.pathname.split('/').pop()!;
      detailCalls.push(`${childId}${url.search}`);
      if (childId === 'child-1') {
        return route.fulfill({
          json: {
            code: 'success',
            desc: '',
            data: {
              task: delegatedTasks[0],
              context: '背景摘要：请重点核对状态同步与幂等重试边界。',
              steps: [
                {
                  id: 'step-1',
                  stepNo: 1,
                  kind: 'thinking',
                  status: 'completed',
                  title: '思考摘要',
                  detailSummary: '先分页通读架构演进笔记。',
                  durationMs: 4000,
                  startedAt: now,
                  finishedAt: now,
                },
                {
                  id: 'step-2',
                  stepNo: 2,
                  kind: 'tool_call',
                  status: 'completed',
                  title: 'read_document',
                  detailSummary: '架构演进笔记 · 第 1 页',
                  inputJson: '{"documentId":"doc-1","offset":0}',
                  outputPreview: '第 1 页摘要',
                  materialId: material.id,
                  durationMs: 400,
                  startedAt: now,
                  finishedAt: now,
                },
              ],
              materials: [
                {
                  id: material.id,
                  title: material.title,
                  documentId,
                  revision: 12,
                  characters: 12000,
                },
              ],
            },
          },
        });
      }
      if (childId === 'child-2') {
        return route.fulfill({
          json: {
            code: 'success',
            desc: '',
            data: {
              task: delegatedTasks[1],
              errorDiagnostic: 'errorCode=timeout modelWaitMs=142400',
              steps: [
                {
                  id: 'step-err',
                  stepNo: 1,
                  kind: 'error',
                  status: 'failed',
                  title: '模型生成阶段超时',
                  detailSummary: '已安全中止该子任务，其余 2 个并行子任务未受影响。',
                  durationMs: 142_400,
                  startedAt: now,
                },
              ],
              materials: [
                {
                  id: material.id,
                  title: material.title,
                  documentId,
                  revision: 12,
                  characters: 12000,
                },
              ],
            },
          },
        });
      }
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            task: delegatedTasks[2],
            fullOutput: '## 审阅结论：结构扎实\n\n1. 开篇动机偏抽象。\n2. 并发锁冲突缺少反例。',
            steps: [
              {
                id: 'step-done-1',
                stepNo: 1,
                kind: 'tool_call',
                status: 'completed',
                title: 'read_document',
                detailSummary: '第 01 篇博客草稿',
                durationMs: 300,
                startedAt: now,
                finishedAt: now,
              },
            ],
            materials: [],
          },
        },
      });
    });

    await page.route(`**/api/v1/agent/tasks/${parentTask.id}/delegated/*/cancel`, route => {
      const parts = new URL(route.request().url()).pathname.split('/');
      const childId = parts[parts.length - 2]!;
      cancelCalls.push(childId);
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            ...delegatedTasks[0],
            status: 'cancelled',
            currentActivity: null,
            errorCode: 'cancelled_by_user',
            errorMessage: '已由用户手动停止该子任务。',
          },
        },
      });
    });

    await page.route(`**/api/v1/agent/tasks/${parentTask.id}/materials/${material.id}*`, route =>
      route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            material,
            offset: 0,
            text: '架构演进笔记冻结原文摘录。',
          },
        },
      }),
    );

    await page.goto('/agent?' + new URLSearchParams({ c: firstId }));

    // 1. Compact cards visible, ZERO on-demand detail requests before clicking a card
    const subagentSection = page
      .locator(`[data-row-key="${parentTask.id}"]`)
      .getByRole('region', { name: '子任务', exact: true });
    await expect(subagentSection).toContainText('子任务 · 3 项');
    await expect(subagentSection).toContainText('read_document · 第 2/3 页');
    await expect(subagentSection).toContainText('超时');
    expect(detailCalls).toEqual([]);

    // 2. Click running card -> opens WorkspacePane subagents tab & fetches detail on demand
    await subagentSection.getByRole('button', { name: /^知识调研.*读取《架构演进笔记》/ }).click();
    const pane = page.locator('[data-agent-workspace-pane]');
    await expect(pane).toBeVisible();
    await expect(pane).toContainText('read_document · 架构演进笔记 · 第 1 页');
    expect(detailCalls).toEqual(['child-1']);

    // 3. Click frozen material chip -> jumps to Files tab and shows frozen text
    await pane.getByRole('button', { name: /架构演进笔记\s*r12/ }).click();
    await expect(pane).toContainText('架构演进笔记冻结原文摘录。');

    // 4. Switch back to 子任务 (3) -> select failed sibling -> warm banner & retry prefill
    await pane.getByRole('tab', { name: /子任务 \(3\)/ }).click();
    await pane.getByRole('tablist', { name: '同批子任务' }).getByRole('tab', { name: /2\s*协议对照/ }).click();
    await expect(pane).toContainText('执行超时（达到 180 秒上限）');
    await pane.getByRole('button', { name: '带此目标重新委派' }).click();
    const composer = page.getByRole('textbox');
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue(/协议对照/);

    // 5. Select succeeded sibling -> full Markdown visible & trace collapsed by default
    await pane.getByRole('tablist', { name: '同批子任务' }).getByRole('tab', { name: /3\s*内容审阅/ }).click();
    await expect(pane.getByRole('heading', { name: '审阅结论：结构扎实' })).toBeVisible();
    await expect(pane.getByRole('button', { name: '查看执行轨迹（1 步）' })).toHaveAttribute('aria-expanded', 'false');

    // 6. Single-child cancel from compact card updates card without calling parent cancel
    await subagentSection.getByRole('button', { name: /停止子任务：读取《架构演进笔记》/ }).click();
    expect(cancelCalls).toEqual(['child-1']);
    await expect(subagentSection).toContainText('已取消');
  });
});

test.describe('Agent 上下文压缩（自动时间线与手动会话分割卡）', () => {
  test('执行时间线按需展开 L2 自动压缩摘要，并可通过顶栏手动压缩会话并展开分割卡', async ({ page }) => {
    await fixture(page);
    const taskId = 'task-' + firstId;
    const earlier = new Date(Date.now() - 120_000).toISOString();
    const compactionItem = {
      id: 'exec-compact-1',
      taskId,
      callId: 'call-compact-1',
      kind: 'compaction',
      name: 'context_compaction',
      status: 'completed',
      preview: '释放约 38k tokens · 压缩 5 轮',
      outputPreview: '',
      startedAt: earlier,
      durationMillis: 840,
      revision: 1,
    };
    const detailCalls: string[] = [];
    const compactionPayloads: Array<{ operationId?: string; instruction?: string | null }> = [];

    await page.route(`**/api/v1/agent/tasks/${taskId}/execution-items`, route =>
      route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: { items: [compactionItem] },
        },
      }),
    );

    await page.route(`**/api/v1/agent/tasks/${taskId}/execution-items/${compactionItem.id}`, route => {
      detailCalls.push(compactionItem.id);
      return route.fulfill({
        json: {
          code: 'success',
          desc: '',
          data: {
            item: compactionItem,
            input: '',
            output: '### 任务内自动交接摘要\n\n- 已冻结关键文档句柄 `materialId=m-42`\n- 后续仅保留最近两轮工具交互',
            inputTruncated: false,
            outputTruncated: false,
          },
        },
      });
    });

    await page.route(`**/api/v1/agent/conversations/${firstId}/compactions`, async route => {
      expect(route.request().method()).toBe('POST');
      const body = route.request().postDataJSON() as { operationId?: string; instruction?: string | null };
      compactionPayloads.push(body);
      const compactedAt = new Date(Date.now() + 60_000).toISOString();
      return route.fulfill({
        status: 201,
        json: {
          code: 'success',
          desc: '',
          data: {
            id: '05020000-0000-4000-8000-000000009901',
            conversationId: firstId,
            messageId: '05020000-0000-4000-8000-000000009902',
            anchorTaskId: taskId,
            compactedTurns: 2,
            sourceChars: 12400,
            summaryChars: 480,
            instruction: body.instruction ?? null,
            summary: '## 会话交接摘要\n\n- 已对齐 OpenAPI 路径与权限边界\n- 原对话消息仍保留可查',
            createdAt: compactedAt,
            sequence: 1,
          },
        },
      });
    });

    await agentPage(page, firstId);

    // 1. Expand task progress -> L2 compaction row is visible & collapsed without pre-fetching detail
    const stepsTrigger = page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first();
    await stepsTrigger.click();
    const compactionRow = page.locator(`[data-execution-record="${compactionItem.id}"]`);
    await expect(compactionRow).toHaveAttribute('data-execution-kind', 'compaction');
    const compactionTrigger = compactionRow.getByRole('button', { name: /已自动压缩较早上下文/ });
    await expect(compactionTrigger).toBeVisible();
    await expect(compactionTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(compactionTrigger).toContainText('释放约 38k tokens · 压缩 5 轮');
    expect(detailCalls).toEqual([]);

    // 2. Click L2 compaction row -> fetches detail on demand & renders Markdown summary
    await compactionTrigger.click();
    await expect(compactionTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(compactionRow.getByRole('heading', { name: '任务内自动交接摘要' })).toBeVisible();
    await expect(compactionRow).toContainText('materialId=m-42');
    expect(detailCalls).toEqual([compactionItem.id]);

    // 3. Trigger manual conversation compaction from the top bar popover
    const topbarTrigger = page.getByRole('button', { name: '压缩上下文' });
    await expect(topbarTrigger).toBeEnabled();
    await topbarTrigger.click();
    await expect(page.getByRole('heading', { name: '压缩较早对话上下文' })).toBeVisible();
    const focusInput = page.getByLabel('保留重点（可选）');
    await focusInput.fill('保留接口与架构决策');
    await page.getByRole('button', { name: '开始压缩' }).click();

    await expect.poll(() => compactionPayloads.length).toBe(1);
    expect(compactionPayloads[0]).toMatchObject({
      operationId: expect.any(String),
      instruction: '保留接口与架构决策',
    });

    // 4. Popover closes, gentle toast appears, divider renders collapsed, and topbar trigger disables until a new turn
    await expect(page.getByRole('heading', { name: '压缩较早对话上下文' })).toHaveCount(0);
    const divider = page.getByRole('log').getByRole('region', { name: '上下文压缩摘要' });
    await expect(divider).toBeVisible();
    const dividerTrigger = divider.getByRole('button', { name: /已压缩较早上下文（涵盖 2 轮）/ });
    await expect(dividerTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(dividerTrigger).toContainText('查看摘要');
    await expect(page.getByRole('button', { name: '压缩上下文' })).toBeDisabled();

    // 5. Expand divider -> displays focus hint and Markdown summary
    await dividerTrigger.click();
    await expect(dividerTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(dividerTrigger).toContainText('收起摘要');
    await expect(divider).toContainText('保留重点：');
    await expect(divider).toContainText('保留接口与架构决策');
    await expect(divider.getByRole('heading', { name: '会话交接摘要' })).toBeVisible();
    await expect(divider).toContainText('已对齐 OpenAPI 路径与权限边界');
  });
});
