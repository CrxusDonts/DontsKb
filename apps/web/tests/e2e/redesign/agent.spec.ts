import { expect, type Page, test } from '@playwright/test';

const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
const firstId = '05020000-0000-4000-8000-000000000001';
const secondId = '05020000-0000-4000-8000-000000000002';
const newId = '05020000-0000-4000-8000-000000000003';
const stamp = Date.now();
const title = `05-02 选区验证 ${stamp}`;
let documentId: string;
let authStorage: { name: string; value: string }[] = [];
test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the running Java backend.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(password => {
    const input = document.querySelector<HTMLInputElement>('#login-password')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, password);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTSKB_TEST_PASSWORD!);
  await page.getByLabel('用户名', { exact: true }).fill('owner');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await page.locator('#login-password').fill('');
      throw new Error('Login failed; credential cleared before diagnostics');
    });
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeAttached();
}
async function restore(page: Page) {
  await page.addInitScript(
    ({ entries, origin }) => {
      if (location.origin === origin) for (const entry of entries) localStorage.setItem(entry.name, entry.value);
    },
    { entries: authStorage, origin: new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5174').origin },
  );
}
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await login(page);
  authStorage = (await page.context().storageState()).origins.flatMap(origin =>
    origin.localStorage.filter(item => item.name.startsWith('dontskb:backend:session:v1:')),
  );
  documentId = await page.evaluate(async title => {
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
                content: [{ type: 'text', text: '这是需要交给 Agent 的选区正文。' }],
              },
            ],
          },
        },
      }),
    });
    if (!response.ok) throw new Error('Cannot create task-owned document');
    return (await response.json()).data.id;
  }, title);
  await page.close();
});
test.afterAll(async ({ browser }) => {
  if (!documentId) return;
  const page = await browser.newPage();
  await restore(page);
  await page.goto('/');
  const cleaned = await page.evaluate(async id => {
    const modulePath = '/src/features/auth/auth-client.ts';
    const { authenticatedFetch } = await import(modulePath);
    const detail = await authenticatedFetch(`/api/v1/documents/${id}`);
    const { data } = await detail.json();
    return (
      await authenticatedFetch(`/api/v1/documents/${id}/trash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseRevision: data.revision }),
      })
    ).ok;
  }, documentId);
  expect(cleaned, 'Clean only the document created by 05-02').toBe(true);
  await page.close();
});

async function fixture(page: Page) {
  const now = new Date().toISOString();
  const conversation = (id: string, name: string) => ({
    id,
    title: name,
    sequence: 0,
    activeTasks: 0,
    pendingApprovals: 0,
    completedTasks: 1,
    createdAt: now,
    updatedAt: now,
  });
  const conversations = [conversation(firstId, '05-02 整理阅读笔记'), conversation(secondId, '05-02 最近对话')];
  const task = (id: string) => ({
    id: 'task-' + id,
    conversationId: id,
    goal: '请整理阅读笔记的主要观点。',
    goalRevision: 1,
    status: 'completed',
    modelId: 'fixture',
    requestedKind: 'auto',
    kind: id === firstId ? 'auto' : 'answer',
    plan: '',
    partialText: '',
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
  let resolved = false;
  let creates = 0;
  await page.route('**/api/v1/agent/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    if (path.endsWith('/models')) return json([{ id: 'fixture', name: '测试绑定模型', version: '1', available: true }]);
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
      if (id === firstId && resolved) current.kind = 'research';
      return json({
        conversation: conversations.find(c => c.id === id),
        tasks: id === newId ? [] : [current],
        sequence: id === firstId && resolved ? 1 : 0,
      });
    }
    if (path.endsWith('/events')) {
      const id = path.split('/').at(-2)!;
      if (id === firstId && !resolved) {
        resolved = true;
        return route.fulfill({
          contentType: 'text/event-stream',
          body: `event: kind_resolved\ndata: ${JSON.stringify({ schemaVersion: 1, eventId: 'resolved', conversationId: id, taskId: 'task-' + id, sequence: 1, occurredAt: now, kind: 'kind_resolved', payload: { kind: 'research', reason: '整理笔记', fallback: true } })}\n\n`,
        });
      }
      return route.fulfill({ contentType: 'text/event-stream', body: ': heartbeat\n\n' });
    }
    if (path.endsWith('/tasks') && request.method() === 'POST') {
      submissions.push(request.postDataJSON());
      return json(task(path.split('/').at(-2)!));
    }
    if (path.endsWith('/context-documents')) return json([]);
    return route.abort();
  });
  return { submissions, creates: () => creates };
}
test.beforeEach(async ({ page }) => {
  await restore(page);
});

async function agentPage(page: Page, id = firstId) {
  await page.goto('/agent?c=' + id);
  await expect(
    page.getByRole('heading', { name: id === firstId ? '05-02 整理阅读笔记' : '05-02 最近对话', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
}

test('URL selection, resolved events, usage, history, and auto submission', async ({ page }) => {
  const { submissions } = await fixture(page);
  await agentPage(page, secondId);
  await agentPage(page);
  await expect(page.getByText('已判断为：研究', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '任务类型' })).toHaveCount(0);
  await page.getByRole('button', { name: '会话用量' }).click();
  await expect(page.getByText('模型请求 3 次', { exact: true })).toBeVisible();
  await expect(page.getByText('工具调用 2 次', { exact: true })).toBeVisible();
  await expect(page.getByText('用时 01:03', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('浏览器中的未发送草稿');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(submissions).toHaveLength(0);
  await input.press('Enter');
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({ kind: 'auto', goal: '浏览器中的未发送草稿' });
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
  await expect(page.getByText('已判断为：研究', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/05-02-agent-page-1280-light.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ animations: 'disabled', path: `${shots}/05-02-agent-page-1280-dark.png` });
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
  await page.screenshot({ animations: 'disabled', path: `${shots}/05-02-agent-page-375-light.png` });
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
  await page.screenshot({ animations: 'disabled', path: `${shots}/05-02-agent-panel-1280-light.png` });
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

test('selected editor text opens the panel and becomes a durable draft; composing Escape keeps the narrow panel', async ({
  page,
}) => {
  const { creates } = await fixture(page);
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
  const panel = page.getByRole('region', { name: 'Agent 面板' });
  await expect(panel.getByRole('textbox')).toHaveValue('这是需要交给 Agent');
  await expect(panel.getByRole('textbox')).toBeFocused();
  await expect(panel.getByRole('button', { name: /05-02 整理阅读笔记/ })).toBeVisible();
  expect(creates()).toBe(0);
  await page.keyboard.press('Meta+j');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('Meta+j');
  await expect(panel.getByRole('textbox')).toHaveValue('这是需要交给 Agent');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(panel).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭', exact: true })).toHaveCount(0);
  const input = panel.getByRole('textbox');
  await input.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229, bubbles: true });
  await expect(panel).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: `${shots}/05-02-agent-panel-375-light.png` });
  await input.press('Escape');
  await expect(panel).toHaveCount(0);
});
