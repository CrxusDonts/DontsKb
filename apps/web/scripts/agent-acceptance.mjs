import assert from 'node:assert/strict';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// 仅由 test_agent.py 在隔离环境启动。
// Java、PostgreSQL、S3、SSE 接真实服务；模型和 MCP 使用测试实现。
// 业务响应不拦截；静态模块仅以受控同步点延迟真实响应。禁用 trace/HAR 和含凭据产物。
const expect = playwrightExpect.configure({ timeout: 25000 });
const origin = process.env.DONTS_TEST_ORIGIN;
const username = process.env.DONTS_TEST_USERNAME;
const password = process.env.DONTS_TEST_PASSWORD;
const evidence = process.env.DONTS_TEST_EVIDENCE;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(username && password && evidence);
const screenshots = join(evidence, 'screenshots');
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
await page.addInitScript(() => {
  const original = window.fetch.bind(window);
  window.__taskSelectionRevisions = [];
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST' && /\/conversations\/[^/]+\/messages$/.test(new URL(request.url).pathname)) {
      const body = await request.clone().json();
      window.__taskSelectionRevisions.push(body.expectedSelectionRevision);
    }
    return original(input, init);
  };
});
page.setDefaultTimeout(25000);
const checks = [];
const layoutMeasurements = [];
const errors = [];
const requests = [];
let observedConversationId;
let responseSequence = 0;
function proposalState(proposal) {
  return { id: proposal.id, status: proposal.status, kind: proposal.kind, hasReceipt: !!proposal.receipt };
}
function snapshotState(snapshot) {
  return {
    sequence: snapshot.sequence,
    tasks: snapshot.tasks.map(task => ({
      id: task.id,
      status: task.status,
      modelRequests: task.modelRequests,
      toolCalls: task.toolCalls,
      proposals: task.proposals.map(proposalState),
    })),
  };
}
page.on('response', async response => {
  const path = new URL(response.url()).pathname;
  const snapshot = path.match(/\/api\/v1\/agent\/conversations\/([^/]+)\/snapshot$/);
  if (snapshot) observedConversationId = snapshot[1];
  if (!snapshot && !path.startsWith('/api/v1/agent/proposals/')) return;
  const record = {
    sequence: ++responseSequence,
    path,
    method: response.request().method(),
    httpStatus: response.status(),
  };
  try {
    const data = (await response.json()).data;
    record.state = snapshot
      ? snapshotState(data)
      : data?.proposal
        ? proposalState(data.proposal)
        : data?.status
          ? proposalState(data)
          : null;
  } catch {
    record.bodyUnavailable = true;
  }
  await appendFile(join(evidence, 'proposal-response-states.jsonl'), JSON.stringify(record) + '\n').catch(() => {});
});
context.on('page', target => target.on('pageerror', error => errors.push(error.name)));
page.on('pageerror', error => errors.push(error.name));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/agent/')) {
    assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
    requests.push(url.pathname);
  }
});
async function login(target) {
  await target.goto(origin + '/login?redirect=%2Fagent');
  await target.getByLabel('用户名', { exact: true }).fill(username);
  await target.getByLabel('密码', { exact: true }).waitFor();
  await target.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, password);
  await target.getByRole('button', { name: '登录', exact: true }).click();
  await target
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await target.locator('#login-password').fill('');
      throw new Error('Login failed; credential cleared');
    });
}
async function call(target, path, body) {
  return target.evaluate(
    async ({ path, body }) => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      const response = await authenticatedFetch(
        '/api/v1/agent/' + path,
        body === undefined
          ? {}
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            },
      );
      if (!response.ok) throw new Error('Acceptance API failed: ' + response.status);
      return (await response.json()).data;
    },
    { path, body },
  );
}
const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
const rows = target => target.getByRole('log', { name: 'Agent 对话' }).locator('article[data-row-key]');
const state = (row, status) => expect(row).toHaveAttribute('data-state', status);
async function send(goal) {
  await input.fill(goal);
  const [response] = await Promise.all([
    page.waitForResponse(
      res => res.request().method() === 'POST' && /\/conversations\/[^/]+\/messages$/.test(new URL(res.url()).pathname),
    ),
    page.getByRole('button', { name: '发送', exact: true }).click(),
  ]);
  assert.ok(response.ok(), 'Message submission must succeed');
  let task;
  try {
    const accepted = (await response.json()).data;
    task = accepted?.task;
  } catch {
    task = undefined;
  }
  if (!task) {
    const convId = conversation ?? observedConversationId ?? new URL(page.url()).searchParams.get('c');
    assert.ok(convId);
    const snapshot = await call(page, `conversations/${convId}/snapshot`);
    task = snapshot.tasks.findLast(item => item.goal === goal);
    assert.ok(task, 'Created task must exist in authoritative snapshot');
  }
  return page.getByRole('log').locator(`[data-row-key="${task.id}"]`);
}
let conversation;
async function agent(target = page) {
  await target.goto(origin + '/agent?c=' + conversation);
  await expect(target.getByRole('region', { name: 'Agent 完整页' })).toBeVisible();
  await expect(target.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
}
async function settings(section, target = page) {
  await target.goto(origin + '/settings?section=' + section);
  await expect(
    target.getByRole('heading', { name: section === 'connections' ? '连接与授权' : 'Agent', exact: true, level: 1 }),
  ).toBeVisible();
}
async function permissions(target = page) {
  await settings('connections', target);
  await expect(target.getByText('正在读取服务设置…')).toHaveCount(0);
  await expect(target.getByRole('status', { name: '正在读取连接' })).toHaveCount(0);
  const group = target.getByRole('group', { name: '收集授权', exact: true });
  await group.getByRole('combobox', { name: '授权会话' }).click();
  const list = await call(target, 'conversations');
  const title = list.find(item => item.id === conversation).title;
  await target.getByRole('option', { name: title, exact: true }).click();
  return group;
}
// All UI/API submissions use the unified conversation messages contract; the deterministic provider
// chooses a business script from the explicit test goal, matching the live tool catalog.
async function seed(target, content, extra = {}) {
  const accepted = await call(target, `conversations/${conversation}/messages`, {
    operationId: crypto.randomUUID(),
    content,
    action: 'new_task',
    rework: false,
    ...extra,
  });
  return target.getByRole('log').locator(`[data-row-key="${accepted.task.id}"]`);
}
async function layout(name, width, height, theme) {
  await page.setViewportSize({ width, height });
  await page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect
    .poll(async () => {
      const box = await page.locator('main form').boundingBox();
      return !!box && box.y > 0 && box.y + box.height <= height + 1;
    })
    .toBe(true);
  const box = await page.locator('main form').boundingBox();
  assert.ok(box.height <= (width < 768 ? 200 : 220));
  layoutMeasurements.push({ scene: name, viewport: { width, height }, composerHeight: box.height });
  await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
}
async function connection(name, profile) {
  await settings('connections');
  const group = page.getByRole('group', { name: '服务连接', exact: true });
  await group.getByRole('button', { name: '新建连接', exact: true }).click();
  await group.getByRole('textbox', { name: '连接名称' }).fill(name);
  await group.getByRole('combobox', { name: '部署连接' }).click();
  await page.getByRole('option', { name: profile, exact: true }).click();
  await group.getByLabel('连接凭据', { exact: true }).fill('synthetic-mcp-only');
  await group.getByRole('button', { name: '创建连接', exact: true }).click();
  const row = group.getByText(name, { exact: true }).locator('../../..');
  await row.getByRole('button', { name: '检测', exact: true }).click();
  await expect(row.getByText('目录已探测', { exact: true })).toBeVisible();
  return { group, row };
}
try {
  let releaseModule;
  const moduleGate = new Promise(resolve => {
    releaseModule = resolve;
  });
  let delayedModule = false;
  const delayConversationModule = async route => {
    delayedModule = true;
    await moduleGate;
    await route.continue();
  };
  await page.route('**/src/features/personal-agent/conversation/agent-conversation.tsx*', delayConversationModule);
  let stableNavigation;
  try {
    await login(page);
    await expect(page.getByRole('status', { name: '正在载入对话' })).toBeVisible();
    assert.ok(delayedModule);
    const navigation = page.getByRole('navigation', { name: '主导航' });
    await expect(navigation).toBeVisible();
    stableNavigation = await navigation.elementHandle();
    await page.screenshot({ path: join(screenshots, 'agent-module-loading-desktop-light.png') });
  } finally {
    releaseModule();
  }
  await expect(page.getByRole('log', { name: 'Agent 对话' })).toBeVisible();
  assert.ok(await stableNavigation.evaluate(node => node.isConnected));
  await page.unroute('**/src/features/personal-agent/conversation/agent-conversation.tsx*', delayConversationModule);
  checks.push('cold conversation module loading retains the same workspace navigation and uses an animated skeleton');
  await page.goto(origin + '/agent');
  await expect(page.getByRole('region', { name: 'Agent 首页' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first()
    .click();
  await expect(input).toBeVisible();
  await page.getByRole('button', { name: '帮我整理收集箱里的卡片', exact: true }).click();
  await expect(input).toHaveValue('帮我整理收集箱里的卡片');
  assert.equal(await rows(page).count(), 0);
  await expect(page.getByRole('combobox', { name: '任务类型' })).toHaveCount(0);
  await page.screenshot({ path: join(screenshots, 'empty-desktop-light.png') });
  await input.fill('LONG 请展示用于滚动验收的长回答');
  await input.dispatchEvent('compositionstart');
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true });
  assert.equal(await rows(page).count(), 0);
  await input.dispatchEvent('compositionend');
  const long = await send('LONG 请展示用于滚动验收的长回答');
  await expect.poll(() => new URL(page.url()).searchParams.get('c')).toBeTruthy();
  conversation = new URL(page.url()).searchParams.get('c');
  await state(long, 'completed');
  await expect(input).toHaveValue('');
  const scroller = page.getByRole('log', { name: 'Agent 对话' });
  assert.ok(await scroller.evaluate(el => el.scrollHeight > el.clientHeight * 2));
  for (const [name, width, height, theme] of [
    ['desktop-light', 1440, 1000, 'light'],
    ['desktop-dark', 1440, 1000, 'dark'],
    ['mobile-light', 390, 844, 'light'],
    ['mobile-dark', 390, 844, 'dark'],
    ['mobile-compact-light', 320, 740, 'light'],
  ]) {
    await scroller.evaluate(el => {
      el.scrollTop = 0;
    });
    await layout(name, width, height, theme);
    await scroller.evaluate(el => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeVisible();
  }
  await input.fill('尚未发送的中文草稿');
  await page.reload();
  await expect(input).toHaveValue('尚未发送的中文草稿');
  await state(rows(page).last(), 'completed');
  const modelPicker = page.getByRole('button', { name: '选择会话模型' });
  await expect(modelPicker).toBeEnabled();
  await modelPicker.click();
  const [modelResponse] = await Promise.all([
    page.waitForResponse(
      response =>
        response.request().method() === 'PUT' &&
        /\/conversations\/[^/]+\/model$/.test(new URL(response.url()).pathname),
    ),
    page.getByRole('menuitem', { name: /^隔离验收模型(?:\s+当前模型)?$/ }).click(),
  ]);
  const selection = (await modelResponse.json()).data;
  assert.ok(selection.revision >= 1);
  await expect(modelPicker).toBeEnabled();
  await expect(input).toHaveValue('尚未发送的中文草稿');
  await send('SLOW 请验证停止');
  assert.equal(await page.evaluate(() => window.__taskSelectionRevisions.at(-1)), selection.revision);
  checks.push('confirmed conversation model revision is submitted with the next task');
  await state(rows(page).last(), 'running');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await state(rows(page).last(), 'cancelled');
  await send('FAIL');
  await state(rows(page).last(), 'blocked');
  await expect(rows(page).last()).toContainText('模型未能完成回答');
  await page.screenshot({ path: join(screenshots, 'mobile-error.png') });
  await send('错误之后继续提问');
  await state(rows(page).last(), 'completed');
  checks.push(
    'unified agent submission, empty suggestion, composition guard, long-answer layouts, durable draft, stop and model-error recovery',
  );

  await page.getByRole('button', { name: '添加附件' }).click();
  await page.getByRole('menuitem', { name: '添加页面', exact: true }).click();
  await page.getByRole('combobox', { name: '搜索页面' }).fill('Agent研究验收');
  await page.getByRole('option', { name: /Agent研究验收 甲/ }).click();
  await send('RESEARCH_KNOWLEDGE 比较三份知识材料，列出依据和限制');
  await state(rows(page).last(), 'completed');
  // Start the inspection from a settled completed snapshot, independent of the
  // active stream's automatic scrolling and late material preview layout.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  let research = rows(page).last();
  await state(research, 'completed');
  await expect(
    research.getByLabel('随消息发送的引用').getByRole('link', { name: /我附带的文章.*Agent研究验收 甲/ }),
  ).toBeVisible();
  const execution = research.getByRole('group', { name: '执行步骤' });
  const processTrigger = execution.locator('[data-slot="chain-of-thought-trigger"]');
  await expect(processTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(processTrigger).toContainText('已回复');
  await processTrigger.click();
  await expect(processTrigger).toHaveAttribute('aria-expanded', 'true');
  await expect(
    execution.getByRole('list', { name: '执行时间线' }).locator('[data-slot="tool-trigger"]').first(),
  ).toBeVisible();
  const sourceList = research.getByRole('button', { name: /本回答引用了 3 份来源/ });
  if ((await sourceList.getAttribute('aria-expanded')) !== 'true') await sourceList.click();
  await research
    .getByRole('region', { name: '来源', exact: true })
    .getByRole('button', { name: /Agent研究验收 长文/ })
    .click();
  const material = page.getByRole('dialog', { name: /Agent研究验收 长文/ });
  await expect(material.getByRole('button', { name: '继续读取材料' })).toBeVisible();
  await material.getByRole('button', { name: '继续读取材料' }).click();
  await expect(material.getByRole('button', { name: '继续读取材料' })).toHaveCount(0);
  await page.screenshot({ path: join(screenshots, 'research-material-mobile.png') });
  await material.getByRole('button', { name: '关闭', exact: true }).click();
  for (const [name, width, height, theme] of [
    ['research-mobile-light', 390, 844, 'light'],
    ['research-desktop-dark', 1440, 1000, 'dark'],
  ]) {
    await research.scrollIntoViewIfNeeded();
    await layout(name, width, height, theme);
  }
  await research.getByRole('button', { name: '执行详情', exact: true }).click();
  const details = page.getByRole('dialog', { name: '任务详情', exact: true });
  await expect(details.getByRole('heading', { name: '任务材料', exact: true })).toBeVisible();
  await expect(details.getByLabel('本次处理请求次数').getByText('模型请求', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(screenshots, 'task-details-mobile-dark.png') });
  await details.getByRole('button', { name: '关闭任务详情' }).click();
  await expect(research.getByRole('button', { name: '执行详情' })).toBeFocused();
  checks.push('unified research, real paginated frozen materials and task-details focus restoration');

  await send('SLOW 排队编辑与引导');
  const steered = rows(page).last();
  await state(steered, 'running');
  await input.fill('可编辑的排队问题');
  await page.getByRole('button', { name: '排队为新任务', exact: true }).click();
  const queue = page.getByRole('region', { name: '待处理任务' });
  const queued = queue.getByRole('listitem', { name: '可编辑的排队问题', exact: true });
  await queued.getByRole('button', { name: '编辑', exact: true }).click();
  const queueEditor = page.getByRole('dialog', { name: '编辑排队目标' });
  await queueEditor.getByRole('textbox', { name: '新的排队目标' }).fill('已经编辑的排队问题');
  await queueEditor.getByRole('button', { name: '保存排队目标' }).click();
  await expect(queueEditor).toBeHidden();
  await queue.getByRole('listitem', { name: '已经编辑的排队问题' }).getByRole('button', { name: '移除' }).click();
  await expect(queue).toBeHidden();
  await expect(rows(page).getByText('已经编辑的排队问题', { exact: true })).toHaveCount(0);
  await input.fill('只总结一句话');
  await page.getByRole('button', { name: '补充到当前任务' }).click();
  await state(steered, 'completed');
  await expect(steered).toContainText('用户引导：只总结一句话');
  checks.push('queued revisioned edit/cancel and explicit steering');

  const editDocument = process.env.DONTS_TEST_EDIT_DOCUMENT;
  const conflictDocument = process.env.DONTS_TEST_CONFLICT_DOCUMENT;
  assert.ok(editDocument && conflictDocument);
  await send('将审批原文改为审批新文，其他文字保留。EDIT_DOCUMENT:' + editDocument);
  await state(rows(page).last(), 'waiting_confirmation');
  let approval = rows(page).last().getByRole('region', { name: '文章修改提案' });
  await expect(approval.getByRole('region', { name: '提案文字差异' })).toHaveCount(0);
  await expect(approval.getByRole('button', { name: '保存修改' })).toHaveCount(0);
  const compare = approval.getByRole('button', { name: '查看并确认' });
  await compare.click();
  const review = page.getByRole('region', { name: '审阅文章', exact: true });
  await expect(review.getByRole('region', { name: '候选正文预览' })).toContainText('审批新文');
  await review.getByRole('tab', { name: '查看差异', exact: true }).click();
  await expect(review.getByRole('region', { name: '提案文字差异' })).toBeVisible();
  await expect(review.locator('[data-change="removed"]').filter({ hasText: '审批原文' })).toBeVisible();
  await expect(review.locator('[data-change="added"]').filter({ hasText: '审批新文' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(compare).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const history = page.getByRole('navigation', { name: 'Agent 会话' });
  const conversationEntry = history.getByRole('button', { name: /LONG 请展示/ }).locator('..');
  await expect(conversationEntry.getByRole('button', { name: '1 项待你确认', exact: true })).toBeVisible();
  await conversationEntry.getByRole('button', { name: '1 项待你确认', exact: true }).click();
  await expect(approval).toBeVisible();
  await approval.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(screenshots, 'approval-pending-desktop-dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await approval.getByRole('button', { name: '查看并确认' }).click();
  await expect(review.getByRole('button', { name: '保存修改', exact: true })).toBeEnabled();
  await context.setOffline(true);
  await review.getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(review.getByText('结果尚未确认，原操作已保留。', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'approval-unknown-mobile-dark.png') });
  await context.setOffline(false);
  await page.reload();
  approval = rows(page).last().getByRole('region', { name: '文章修改提案' });
  await expect(approval.getByText('结果尚未确认，原操作已保留。', { exact: true })).toBeVisible();
  await approval.getByRole('button', { name: '查看原提案' }).click();
  await review.getByRole('button', { name: '核实结果' }).click();
  await expect(approval.getByText('已保存修改', { exact: true })).toBeVisible();
  await state(rows(page).last(), 'completed');
  const completedEdit = rows(page).last();
  const completedId = await completedEdit.getAttribute('data-row-key');
  const snapshot = await call(page, `conversations/${conversation}/snapshot`);
  const completedUsage = snapshot.tasks.find(task => task.id === completedId).executionUsage;
  assert.equal(completedUsage.toolAttempts, completedUsage.toolCharges + 1);
  const completedSteps = completedEdit.getByRole('group', { name: '执行步骤' });
  const completedTrigger = completedSteps.locator('[data-slot="chain-of-thought-trigger"]');
  const wasOpen = (await completedTrigger.getAttribute('aria-expanded')) === 'true';
  if (!wasOpen) await completedTrigger.click();
  await expect(completedTrigger).toHaveAttribute('aria-expanded', 'true');
  await expect(completedTrigger).not.toContainText('步');
  await expect(completedSteps.getByRole('list', { name: '执行时间线' })).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'execution-attempts-mobile.png') });
  if (!wasOpen) await completedTrigger.click();
  await completedEdit.getByRole('button', { name: '执行详情', exact: true }).click();
  const editDetails = page.getByRole('dialog', { name: '任务详情', exact: true });
  await expect(editDetails.getByLabel('本次处理请求次数')).toContainText(`${completedUsage.toolAttempts} 次`);
  await editDetails.getByRole('button', { name: '关闭任务详情', exact: true }).click();
  checks.push(
    'history approval hint locates pending proposal, full comparison, offline unknown approval persisted and original operation retried to receipt',
  );
  checks.push(
    'the execution timeline stays separate from current-round attempts and the deduplicated ASK charge in task details',
  );

  await send('将审批原文改为审批新文。EDIT_DOCUMENT:' + conflictDocument);
  await state(rows(page).last(), 'waiting_confirmation');
  const article = await context.newPage();
  await article.goto(origin + '/documents/' + conflictDocument);
  const title = article.getByRole('textbox', { name: '页面标题' });
  await expect(title).toBeEditable();
  const saved = article.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/documents/' + conflictDocument &&
      response.request().method() === 'PUT' &&
      response.ok(),
  );
  await title.fill('浏览器并发保存的标题');
  await title.blur();
  await saved;
  approval = rows(page).last().getByRole('region', { name: '文章修改提案' });
  await approval.getByRole('button', { name: '查看并确认' }).click();
  await review.getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(review.getByRole('alert')).toContainText('文章已更新，此次修改尚未保存');
  await expect(review.getByRole('button', { name: '保存修改', exact: true })).toHaveCount(0);
  await expect(review.getByRole('link', { name: '查看当前文章' })).toHaveAttribute(
    'href',
    '/documents/' + conflictDocument,
  );
  await review.getByRole('button', { name: '返回对话' }).click();
  await article.keyboard.press('Meta+j');
  const contextual = article.getByRole('region', { name: 'Agent 面板' });
  await contextual.getByRole('button', { name: '附加当前文章' }).click();
  await expect(contextual.getByRole('button', { name: /移除上下文 浏览器并发保存的标题/ })).toBeVisible();
  await expect(contextual.getByRole('link', { name: /查看当前文章 浏览器并发保存的标题/ })).toHaveAttribute(
    'href',
    '/documents/' + conflictDocument,
  );
  await article.screenshot({ path: join(screenshots, 'article-context-sidebar.png') });
  await contextual.getByRole('button', { name: '关闭 Agent', exact: true }).click();
  await expect(title).toHaveValue('浏览器并发保存的标题');
  await article.close();
  checks.push(
    'concurrent editor save keeps immutable proposal conflicted; shared contextual panel preserves saved editor state',
  );

  const captureId = process.env.DONTS_TEST_CAPTURE;
  assert.ok(captureId);
  await page.goto(origin + '/captures/' + captureId);
  await page.getByRole('button', { name: '问问 Agent', exact: true }).click();
  const captureSide = page.getByRole('region', { name: 'Agent 面板' });
  const attachCaptureBtn = captureSide.getByRole('button', { name: '附加当前卡片', exact: true });
  await expect(captureSide.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  if (await attachCaptureBtn.isVisible().catch(() => false)) {
    await attachCaptureBtn.click();
  }
  await expect(captureSide.getByRole('button', { name: /移除卡片/ })).toBeVisible();
  await expect(captureSide.getByRole('link', { name: /查看当前收集项/ })).toHaveAttribute(
    'href',
    '/captures/' + captureId,
  );
  await captureSide.locator('header button').first().click();
  await page.getByRole('menuitem', { name: /LONG 请展示/ }).click();
  await expect(captureSide.locator('article[data-row-key]').first()).toBeVisible();
  await seed(page, '整理当前卡片 COLLECT_CAPTURE:' + captureId, {
    contextRefs: [{ refType: 'capture', captureId, revision: 0 }],
  });
  let collect = captureSide.locator('article[data-row-key]').last();
  await state(collect, 'waiting_confirmation');
  let captureApproval = collect.getByRole('region', { name: '收集条目提案' });
  await expect(captureApproval).toContainText('根据实际目标整理的未发布文字条目。');
  await captureApproval.getByRole('button', { name: '保存到收集箱' }).click();
  await expect(captureApproval.getByText('收集条目已创建', { exact: true })).toBeVisible();
  await state(collect, 'completed');
  let grants = await permissions();
  await grants.getByRole('button', { name: '授权此设备一小时' }).click();
  await expect(grants.getByText('已授权新建文字条目', { exact: true }).first()).toBeVisible();
  const sibling = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const other = await sibling.newPage();
    await login(other);
    await agent(other);
    await other.getByRole('button', { name: '打开侧栏', exact: true }).click();
    const history = other.getByRole('navigation', { name: 'Agent 会话' });
    await history.getByRole('searchbox', { name: '搜索会话' }).fill('LONG 请展示');
    await history.getByRole('button', { name: /LONG 请展示/ }).click();
    await other.keyboard.press('Escape');
    await state(rows(other).last(), 'completed');
    const otherGrants = await permissions(other);
    await expect(otherGrants.getByText('其他设备', { exact: true }).first()).toBeVisible();
    await agent(other);
    await seed(other, '另一设备应等待确认 COLLECT_CAPTURE:' + captureId, {
      contextRefs: [{ refType: 'capture', captureId, revision: 0 }],
    });
    await state(rows(other).last(), 'waiting_confirmation');
    await other.getByRole('button', { name: '停止', exact: true }).click();
    await state(rows(other).last(), 'cancelled');
  } finally {
    await sibling.close();
  }
  grants = await permissions();
  await grants.getByRole('button', { name: '撤销授权', exact: true }).click();
  await expect(grants.getByText('已撤销', { exact: true }).first()).toBeVisible();
  checks.push(
    'saved capture attachment, formal create receipt, grant/revoke and separate login cannot inherit device permission',
  );

  await settings('agent');
  const memory = page.getByRole('group', { name: '长期记忆', exact: true });
  await memory.getByRole('button', { name: '添加记忆', exact: true }).click();
  await memory.getByRole('textbox', { name: '新增记忆' }).fill('浏览器确认的回答偏好');
  await memory.getByRole('button', { name: '确认保存记忆', exact: true }).click();
  await expect(memory.getByText('浏览器确认的回答偏好', { exact: true })).toBeVisible();
  await memory.getByRole('button', { name: '管理记忆 浏览器确认的回答偏好', exact: true }).click();
  await page.getByRole('menuitem', { name: '纠正', exact: true }).click();
  await memory.getByRole('textbox', { name: '纠正内容' }).fill('浏览器纠正后的偏好');
  await memory.getByRole('button', { name: '确认保存记忆' }).click();
  await expect(memory.getByText('浏览器纠正后的偏好', { exact: true })).toBeVisible();
  await memory.getByRole('button', { name: '管理记忆 浏览器纠正后的偏好', exact: true }).click();
  await page.getByRole('menuitem', { name: '撤销记忆', exact: true }).click();
  await memory.getByRole('button', { name: '确认撤销记忆', exact: true }).click();
  await expect(memory.getByText('浏览器纠正后的偏好', { exact: true })).toHaveCount(0);
  checks.push('real confirmed memory creation, CAS correction and revocation');

  let { group } = await connection('浏览器服务连接', 'contract');
  await group.getByRole('button', { name: '浏览器服务连接 工具授权' }).click();
  await expect(group.getByText(/^deceptively_write ·/)).toBeVisible();
  await group.getByRole('checkbox', { name: '授权此设备查询 lookup', exact: true }).click();
  await expect(group.getByRole('checkbox', { name: '授权此设备查询 lookup', exact: true })).toBeChecked();
  assert.ok(
    await page.evaluate(() => !Object.values(localStorage).some(value => value.includes('synthetic-mcp-only'))),
  );
  await agent();
  await seed(page, 'MCP_QUERY 查询并引用连接证据');
  await state(rows(page).last(), 'completed');
  const mcpSources = rows(page).last().getByRole('region', { name: '来源', exact: true });
  const mcpToggle = rows(page)
    .last()
    .getByRole('button', { name: /本回答引用了.*份来源/ });
  if ((await mcpToggle.getAttribute('aria-expanded')) === 'false') {
    await mcpToggle.click();
  }
  await expect(mcpSources).toContainText('lookup');
  await settings('connections');
  group = page.getByRole('group', { name: '服务连接' });
  await group.getByRole('button', { name: '浏览器服务连接 工具授权' }).click();
  await group.getByRole('checkbox', { name: '授权此设备查询 lookup', exact: true }).click();
  await expect(group.getByRole('checkbox', { name: '授权此设备查询 lookup', exact: true })).not.toBeChecked();
  checks.push(
    'encrypted MCP connection, probed catalog, explicit device read grant, real protocol material and revoke',
  );

  ({ group } = await connection('服务操作验收连接', 'actions'));
  await group.getByRole('button', { name: '服务操作验收连接 工具授权' }).click();
  await group.getByRole('checkbox', { name: '允许此设备提出操作申请 update_note', exact: true }).click();
  await expect(group.getByRole('checkbox', { name: '允许此设备提出操作申请 update_note', exact: true })).toBeChecked();
  await agent();
  await seed(page, 'MCP_ACTION:browser-normal');
  await state(rows(page).last(), 'waiting_confirmation');
  let action = rows(page).last().getByRole('region', { name: '服务操作提案' });
  await expect(action).toContainText('browser-normal');
  await action.getByRole('button', { name: '查看参数' }).click();
  await expect(page.getByRole('dialog', { name: '全部参数' }).getByRole('table')).toBeVisible();
  await page.keyboard.press('Escape');
  await action.getByRole('button', { name: '确认执行', exact: true }).click();
  await expect(action.getByText('服务结果已核实', { exact: true })).toBeVisible();
  await state(rows(page).last(), 'completed');
  await seed(page, 'MCP_ACTION:browser-unknown LOSE_RESPONSE');
  await state(rows(page).last(), 'waiting_confirmation');
  action = rows(page).last().getByRole('region', { name: '服务操作提案' });
  await action.getByRole('button', { name: '确认执行', exact: true }).click();
  await expect(action.getByText('结果未知', { exact: true })).toBeVisible();
  await page.reload();
  action = rows(page).last().getByRole('region', { name: '服务操作提案' });
  await expect(action.getByRole('button', { name: '确认执行' })).toHaveCount(0);
  await action.getByRole('button', { name: '核实结果' }).click();
  await expect(action.getByText('服务结果已核实', { exact: true })).toBeVisible();
  await state(rows(page).last(), 'completed');
  await layout('mcp-action-receipt-mobile-dark', 390, 844, 'dark');
  checks.push(
    'real remote ASK approval, full parameters, asynchronous receipt, unknown result reload and read-only reconciliation',
  );

  const adjustDocument = process.env.DONTS_TEST_ADJUST_DOCUMENT;
  await send('EDIT_DOCUMENT:' + adjustDocument + ' 修改审批原文');
  await state(rows(page).last(), 'waiting_confirmation');
  const adjust = rows(page).last().getByRole('region', { name: '文章修改提案' });
  await adjust.getByRole('button', { name: '查看并确认' }).click();
  await review.getByRole('button', { name: '让助手调整…' }).click();
  await expect(input).toHaveValue('请调整：');
  await expect(input).toBeFocused();
  await state(rows(page).last(), 'waiting_confirmation');
  await input.fill('只修改目标文章，保留其他正文 EDIT_DOCUMENT:' + adjustDocument);
  await page.getByRole('button', { name: '补充到当前任务' }).click();
  await expect(rows(page).last().getByRole('region', { name: '文章修改提案' })).toHaveCount(2);
  await state(rows(page).last(), 'waiting_confirmation');
  const adjustedTrigger = rows(page)
    .last()
    .getByRole('group', { name: '执行步骤' })
    .locator('[data-slot="chain-of-thought-trigger"]');
  if ((await adjustedTrigger.getAttribute('aria-expanded')) !== 'true') {
    await adjustedTrigger.click();
  }
  await rows(page).last().getByRole('button', { name: '执行详情' }).click();
  await expect(page.getByRole('dialog', { name: '任务详情' })).toContainText('目标版本第 2 版');
  await page.getByRole('button', { name: '关闭任务详情' }).click();
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await state(rows(page).last(), 'cancelled');
  checks.push(
    'adjustment only fills draft; explicit steering advances revision, retains old proposal and awaits separate approval',
  );

  await page.evaluate(() => {
    document.documentElement.dataset.platform = 'mobile';
    document.documentElement.style.setProperty('--mobile-safe-top', '24px');
    document.documentElement.style.setProperty('--mobile-safe-bottom', '20px');
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', '240px');
  });
  await expect
    .poll(async () => {
      const box = await page.locator('main form').boundingBox();
      return !!box && box.y + box.height <= page.viewportSize().height - 240 + 1;
    })
    .toBe(true);
  await page.screenshot({ path: join(screenshots, 'agent-native-insets-simulated.png') });
  checks.push('layout-only native inset/keyboard simulation; no physical IME or native-shell claim');
  assert.equal(errors.length, 0, 'No browser runtime errors');
  assert.ok(requests.some(path => path.endsWith('/events')));
  await writeFile(
    join(evidence, 'browser-report.json'),
    JSON.stringify(
      {
        checks,
        layoutMeasurements,
        syntheticModel: true,
        syntheticKindLimit: 'collect/action/research MCP seeded by explicit public API',
        physicalIme: false,
        nativeMobileKeyboard: false,
        nativeShell: false,
        errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (observedConversationId) {
    try {
      const snapshot = await call(page, `conversations/${observedConversationId}/snapshot`);
      await writeFile(
        join(evidence, 'browser-authoritative-failure-state.json'),
        JSON.stringify(snapshotState(snapshot), null, 2),
      );
    } catch {
      /* Preserve the original browser failure. */
    }
  }
  if (new URL(page.url()).pathname !== '/login') {
    await page.screenshot({ path: join(screenshots, 'browser-failure.png') }).catch(() => {});
    await writeFile(
      join(evidence, 'browser-failure-details.json'),
      JSON.stringify(
        await page
          .getByRole('log')
          .locator('article[data-row-key]')
          .last()
          .evaluate(row => ({
            state: row.getAttribute('data-state'),
            details: Array.from(row.querySelectorAll('details')).map(element => ({
              open: element.open,
              summary: element.querySelector('summary')?.textContent,
              display: getComputedStyle(element).display,
              content: element.innerHTML.slice(0, 4000),
            })),
          }))
          .catch(() => null),
        null,
        2,
      ),
    );
  }
  throw error;
} finally {
  await context.close();
  await browser.close();
}
