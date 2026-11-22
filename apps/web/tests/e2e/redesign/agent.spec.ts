import type { BackendComponents } from '@dontskb/api-client';
import { expect, type Page, test } from '@playwright/test';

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
    if (path === '/api/v1/agent/memory-settings') return json({ enabled: false, revision: 1 });
    if (
      path === '/api/v1/agent/memories' ||
      path === '/api/v1/agent/connections' ||
      path === '/api/v1/agent/connection-profiles'
    )
      return json([]);
    unexpectedApi.push(`${route.request().method()} ${path}`);
    return route.abort();
  });
});
test.afterEach(() => expect(unexpectedApi, 'All API calls must be scripted; no Java backend is used').toEqual([]));

async function fixture(page: Page, running = false) {
  const now = new Date().toISOString();
  const conversation = (id: string, name: string) => ({
    id,
    title: name,
    sequence: 0,
    attention: [],
    createdAt: now,
    updatedAt: now,
  });
  const conversations = [conversation(firstId, '05-02 整理阅读笔记'), conversation(secondId, '05-02 最近对话')];
  const task = (id: string) => ({
    id: 'task-' + id,
    conversationId: id,
    goal: '请整理阅读笔记的主要观点。',
    goalRevision: 1,
    status: running ? 'running' : 'completed',
    modelId: 'fixture',
    requestedKind: 'agent',
    kind: 'agent',
    plan: '',

    answer:
      '阅读笔记可以围绕问题、依据与后续行动展开。\n\n先记录自己的问题，再整理原文依据，最后写下接下来想尝试的做法。',
    toolCalls: 2,
    modelRequests: 3,
    activeMillis: 63000,
    authorization: 1,
    materials: [],
    proposals: [],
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
            baseUrl: 'https://example.test/v1',
            modelName: 'fixture',
            enabled: true,
            archived: false,
            hasApiKey: true,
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
        tasks: id === newId ? [] : [current],
        sequence: 0,
      });
    }
    if (path.endsWith('/events')) {
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    if (path.endsWith('/tasks') && request.method() === 'POST') {
      submissions.push(request.postDataJSON());
      return json(task(path.split('/').at(-2)!));
    }
    if (path.endsWith('/context-documents')) return json([{ id: documentId, title, snippet: '已保存页面正文' }]);
    if (path.endsWith('/steer')) {
      steers.push(request.postDataJSON());
      return json(task(firstId));
    }
    if (path.endsWith('/cancel')) {
      stops++;
      return json(task(firstId));
    }
    return route.fallback();
  });
  return { submissions, steers, stops: () => stops, creates: () => creates, task };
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
  expect(submissions[0]).toMatchObject({ goal: '浏览器中的未发送草稿' });
  expect(submissions[0]).not.toHaveProperty('kind');
  await page.getByRole('navigation', { name: 'Agent 会话' }).getByRole('button', { name: '05-02 最近对话' }).click();
  await expect(page).toHaveURL(new RegExp('c=' + secondId));
  await page.goBack();
  await expect(page.getByRole('heading', { name: '05-02 整理阅读笔记', exact: true })).toBeVisible();
  await page.goto('/agent');
  await expect(page).toHaveURL(new RegExp('c=' + firstId));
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
        (await page.getByRole('heading', { name: '05-02 整理阅读笔记', exact: true }).locator('..').boundingBox())?.y,
    )
    .toBe(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-page-375-light.png` });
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
    goal: '> 这是需要交给 Agent\n\n解释选区',
    contextDocumentIds: [documentId],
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
    goal: '整理附件',
    contextDocumentIds: [documentId],
    contextCaptureIds: ['05030000-0000-4000-8000-000000000001'],
  });
});

test('running composer queues, steers with a durable send mode, and stops; captures its three visual sizes', async ({
  page,
}) => {
  const { submissions, steers, stops } = await fixture(page, true);
  await agentPage(page);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('先排队');
  await page.getByRole('button', { name: '排队发送', exact: true }).click();
  await expect.poll(() => submissions.length).toBe(1);
  await page.getByRole('group', { name: '发送方式' }).getByRole('button', { name: '引导' }).click();
  await input.fill('缩小范围');
  await page.getByRole('button', { name: '发送引导' }).click();
  await expect.poll(() => steers.length).toBe(1);
  expect(steers[0]).toMatchObject({ baseRevision: 1, instruction: '缩小范围' });
  // 请求发出不代表已收到回执；重载后应保留结果未知的草稿供恢复。
  await expect(input).toHaveValue('');
  await page.reload();
  await expect(page.getByRole('group', { name: '发送方式' }).getByRole('button', { name: '引导' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await input.fill('请优先检查来源');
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
    requestedKind: 'agent',
    kind: 'agent',
    plan: '',

    answer:
      '有两篇直接相关的笔记[1](dontskb-material:source-a)，另有一张收集卡片提到了砍价场景[2](dontskb-material:source-b)。\n\n建议先写下自己的估价，再对照对方的报价。\n\n```text\n先估价 → 再比较 → 做决定\n```',
    toolCalls: 3,
    modelRequests: 2,
    activeMillis: 41000,
    authorization: 1,
    materials,
    proposals: [],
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
        sequence: 0,
        tasks: [
          task(),
          { ...task(), id: 'queued-message', status: 'queued', goal: queuedGoal, answer: '', materials: [] },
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
  await expect(queued.locator('p').filter({ hasText: /^只整理核心观点$/ })).toBeVisible();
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
        data: { conversation: { id: firstId, title: '05-04 新对话' }, sequence: 0, tasks: [] },
      },
    }),
  );
  await page.goto('/agent?c=' + firstId);
  await page.getByRole('button', { name: '帮我整理收集箱里的卡片', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('帮我整理收集箱里的卡片');
  expect(submissions).toHaveLength(0);
  await captureScenes(page, 'empty');
  await page.goto('/documents/' + documentId);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  await page.keyboard.press('Meta+j');
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await panel.getByRole('textbox').fill('');
  await panel.getByRole('button', { name: '总结这个页面', exact: true }).click();
  await expect(panel.getByRole('textbox')).toHaveValue('总结这个页面');
  expect(submissions).toHaveLength(0);
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-empty-panel-1280-light.png` });
});

test('05-04 running steps stay collapsed and only the composer stops execution', async ({ page }) => {
  const { stops } = await fixture(page, true);
  await agentPage(page);
  await expect(page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first()).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  const steps = page.getByRole('group', { name: '执行步骤' }).first();
  await expect(steps.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
  await steps.locator('[data-slot="chain-of-thought-trigger"]').first().click();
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
    requestedKind: 'agent',
    kind: 'agent',
    plan: '',

    answer: '已准备好修改建议，请核对后确认。',
    toolCalls: 3,
    modelRequests: 2,
    activeMillis: 41000,
    authorization: 1,
    materials: [],
    proposals,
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
        tasks: [task()],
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
        operationId: 'fixture-confirm-' + p.id,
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
  const compare = doc.getByRole('button', { name: '查看并确认' });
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
  await review.getByRole('button', { name: '调整要求' }).click();
  await expect(input).toHaveValue('已有草稿\n\n请调整：');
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
  await expect(review.getByRole('button', { name: '调整要求', exact: true })).toBeVisible();
  await expect(review.getByRole('button', { name: '拒绝', exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const buttons = await Promise.all(
        ['保存修改', '调整要求', '拒绝'].map(name => review.getByRole('button', { name, exact: true }).boundingBox()),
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
  await panelProposal.getByRole('button', { name: '查看并确认' }).click();
  await expect(review).toBeVisible();
  await expect(page.getByRole('dialog', { name: '审阅文章', exact: true })).toHaveCount(0);
  await expect(review.getByRole('button', { name: '保存修改' })).toBeVisible();
  await expect(review.getByRole('button', { name: '调整要求', exact: true })).toBeVisible();
  await expect(review.getByRole('button', { name: '拒绝', exact: true })).toBeVisible();
  expect(decisions).toHaveLength(0);
  await review.getByRole('button', { name: '调整要求', exact: true }).click();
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
  await panelProposal.getByRole('button', { name: '查看并确认' }).click();
  await expect
    .poll(async () => {
      const boxes = await Promise.all(
        ['保存修改', '调整要求', '拒绝'].map(name => review.getByRole('button', { name, exact: true }).boundingBox()),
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
  await doc.scrollIntoViewIfNeeded();
  await page.screenshot({ animations: 'disabled', path: `${shots}/agent-proposals-375-light.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await doc.getByRole('button', { name: '查看并确认' }).click();
  await review.getByRole('button', { name: '保存修改' }).click();
  await expect(review.getByText('结果尚未确认，原操作已保留。', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: '核实结果' }).click();
  await expect(doc.getByText('已保存修改', { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(2);
  expect(decisions[1]).toEqual(decisions[0]);
  await capture.getByText('查看完整正文', { exact: true }).click();
  await expect(capture.getByLabel('完整收集正文')).toContainText('第四行：延后阅读。');
  await capture.getByRole('button', { name: '保存到收集箱', exact: true }).click();
  await expect(capture.getByText('已应用', { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(3);
});

test('05-05 task banners: queued edit, cancellation, new-budget resume and stopped state', async ({ page }) => {
  await fixture(page);
  const now = new Date().toISOString();
  const base = {
    conversationId: firstId,
    goalRevision: 1,
    modelId: 'fixture',
    requestedKind: 'agent',
    kind: 'agent',
    plan: '',

    toolCalls: 0,
    modelRequests: 0,
    activeMillis: 0,
    authorization: 1,
    materials: [],
    proposals: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
  };
  const tasks = [
    { ...base, id: 'banner-queued', goal: '接下来整理核心观点', status: 'queued' },
    { ...base, id: 'banner-blocked', goal: '继续研究锚定效应', status: 'blocked', blocker: 'execution_interrupted' },
    { ...base, id: 'banner-limit', goal: '进一步查阅全部材料', status: 'blocked', blocker: 'agent_budget_exhausted' },
    { ...base, id: 'banner-stopped', goal: '暂停这次研究', status: 'cancelled' },
  ];
  const actions: string[] = [];
  await page.route('**/api/v1/agent/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/snapshot'))
      return json({ conversation: { id: firstId, title: '05-05 任务横幅', sequence: 0 }, tasks, sequence: 0 });
    if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    const t = tasks.find(t => path.includes(t.id));
    if (t && path.endsWith('/resume')) {
      actions.push('resume');
      return json(t);
    }
    if (t && path.endsWith('/cancel')) {
      actions.push('cancel');
      return json({ ...t, status: 'cancelled' });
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
  await expect(queued.locator('p').filter({ hasText: /^先整理定义$/ })).toBeVisible();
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
  await log.locator('[data-row-key="banner-blocked"]').getByRole('button', { name: '继续任务', exact: true }).click();
  await expect.poll(() => actions.filter(x => x === 'resume').length).toBe(1);
  await queued.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(() => actions.filter(x => x === 'cancel').length).toBe(1);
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
    kind: 'agent',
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
          sequence: snapshots > 1 ? 4 : 0,
          tasks: [
            {
              ...current,
              ...(snapshots > 1
                ? { status: 'completed', answer: '重同步后的完整回答[依据](dontskb-material:stream-source)' }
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
      `event: message_delta\ndata: ${JSON.stringify({ schemaVersion: 1, conversationId: firstId, taskId: current.id, eventId: 'stream-' + sequence, sequence, kind: 'message_delta', payload: { messageId: 'stream-live', text } })}\n\n`;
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
  const streamSource = page.getByRole('button', { name: '来源 1：流式来源' });
  await expect(streamSource).toBeVisible();
  await streamSource.click();
  const streamDialog = page.getByRole('dialog', { name: '流式来源' });
  await expect(streamDialog).toContainText('流式来源的真实摘录');
  await streamDialog.getByRole('button', { name: '关闭', exact: true }).click();
  // 下次连接跳过序号 3 时，不补造增量，而以新快照为准。
  await page.route('**/api/v1/agent/conversations/*/events?*', route =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `event: message_delta\ndata: ${JSON.stringify({ schemaVersion: 1, conversationId: firstId, taskId: current.id, eventId: 'gap', sequence: 7, kind: 'message_delta', payload: { messageId: 'stream-live', text: '不得拼接' } })}\n\n`,
    }),
  );
  await expect(page.getByLabel('Agent 回答')).toContainText('重同步后的完整回答');
  await expect(page.getByLabel('Agent 回答')).not.toContainText('不得拼接');
  await expect.poll(() => snapshots).toBeGreaterThan(2);
  await expect(page.getByLabel('正在输出')).toHaveCount(0);
  const stepsTrigger = page.getByRole('log').locator('[data-slot="chain-of-thought-trigger"]').first();
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(stepsTrigger).toContainText('1 个来源');
  await stepsTrigger.press('Enter');
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'true');
  await stepsTrigger.press('Enter');
  await expect(stepsTrigger).toHaveAttribute('aria-expanded', 'false');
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
  const { task } = await fixture(page, true);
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
    answer: '',

    currentAction: 'prepare_document_create',
    proposals: [proposal],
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
    if (path.endsWith('/snapshot'))
      return json({
        conversation: { id: firstId, title: '统一助手', sequence },
        tasks: [{ ...current, proposals: sequence >= 3 ? [proposal] : [] }],
        sequence,
      });
    if (path.endsWith('/events')) {
      stream++;
      const frame = (sequence: number, kind: string, payload: unknown) =>
        `event: ${kind}\ndata: ${JSON.stringify({
          schemaVersion: 1,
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
  await page.getByRole('group', { name: '执行步骤' }).locator('[data-slot="chain-of-thought-trigger"]').first().click();
  const thinking = page.locator('[data-slot="reasoning-trigger"]').first();
  const thoughts = page.locator('[data-slot="reasoning-block"]').first();
  await expect(thinking).toHaveAttribute('aria-expanded', 'false');
  await thinking.click();
  await expect(thinking).toHaveAttribute('aria-expanded', 'true');
  await expect(thoughts).toContainText('先整理阅读目标，再准备新页面。');
  await expect(page.getByRole('group', { name: '执行步骤' })).toContainText('生成文章候选');
  await expect(page.getByText(/已判断为/)).toHaveCount(0);
  release();
  const card = page.getByRole('region', { name: '新建页面提案' });
  await expect(card.getByRole('heading', { name: '新建《阅读计划》' })).toBeVisible();
  await expect(thinking).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByText(/基于第/)).toHaveCount(0);
  await expect(card.getByRole('link', { name: '阅读计划' })).toHaveCount(0);
  expect(confirms).toBe(0);
  const readsBefore = treeReads;
  await card.getByRole('button', { name: '查看并确认' }).click();
  await page.getByRole('region', { name: '审阅文章', exact: true }).getByRole('button', { name: '创建文章' }).click();
  await expect(card.getByText('已创建文章')).toBeVisible();
  await expect(card.getByRole('link', { name: '阅读计划' })).toHaveAttribute('href', '/documents/' + createdId);
  await page.goto('/');
  await expect.poll(() => treeReads).toBeGreaterThan(readsBefore);
  await expect(page.getByRole('treeitem', { name: /阅读计划/ })).toBeVisible();
  expect(confirms).toBe(1);
});

test('execution timeline interleaves narration, preserves failed attempts, loads details and finishes with a distinct answer', async ({
  page,
}) => {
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
  let finished = false;
  let detailAttempts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const current = () => ({
    id: taskId,
    conversationId: firstId,
    goal: '生成 MySQL 架构图',
    goalRevision: 1,
    kind: 'agent',
    requestedKind: 'agent',
    modelId: 'fixture',
    modelRequests: 2,
    toolCalls: 2,
    activeMillis: 3200,
    authorization: 1,
    materials: [],
    proposals: [],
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
        tasks: [current()],
        sequence: finished ? 2 : 0,
      });
    if (path.endsWith('/execution-items')) return json({ items: [corrected, failed, narration] });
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
        `event: ${kind}\ndata: ${JSON.stringify({ schemaVersion: 1, conversationId: firstId, taskId, eventId: 'timeline-' + sequence, sequence, kind, payload })}\n\n`;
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
  await expect(page.getByText(narration.preview)).toBeVisible();
  await expect(page.getByText('旧说明不会拼进正文。')).toHaveCount(0);
  const correction = page
    .locator('[data-slot="chain-of-thought-step"]')
    .filter({ has: page.getByText('需修正', { exact: true }) })
    .last();
  await correction.locator('[data-slot="chain-of-thought-step-trigger"]').click();
  await expect(correction.getByRole('button', { name: '重试', exact: true })).toBeVisible();
  await correction.getByRole('button', { name: '重试', exact: true }).click();
  await expect(correction.getByText('table.columns', { exact: true })).toBeVisible();
  await correction.getByRole('button', { name: '原始参数与返回', exact: true }).click();
  await expect(correction.getByRole('heading', { name: '输入', exact: true })).toBeVisible();
  await expect(correction.locator('pre').last()).toContainText('table.columns');
  await expect.poll(() => page.getByRole('log', { name: 'Agent 对话' }).evaluate(el => el.scrollTop)).toBe(0);
  await page.screenshot({ path: `${shots}/agent-timeline-running.png` });
  finished = true;
  release();
  await expect(page.getByLabel('Agent 回答')).toHaveText('MySQL 架构图已准备好。');
  await expect(
    page.getByRole('group', { name: '执行步骤' }).locator('[data-slot="chain-of-thought-trigger"]').first(),
  ).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('group', { name: '执行步骤' }).locator('[data-slot="chain-of-thought-trigger"]').first().click();
  await expect(page.getByText('需修正', { exact: true })).toBeVisible();
  await expect(page.getByText('已返回', { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: `${shots}/agent-timeline-mobile.png` });
});
