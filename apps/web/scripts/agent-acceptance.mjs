import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// Only invoked by DontsKb-server/scripts/test_agent.py. Real UI/Java/PG/Redis/SSE;
// provider is explicitly synthetic. No request interception, trace or HAR.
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
page.setDefaultTimeout(25000);
const checks = [];
const layoutMeasurements = [];
const errors = [];
page.on('pageerror', error => errors.push(error.name));
const requests = [];
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/agent/')) {
    assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
    requests.push(url.pathname);
  }
});
try {
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(origin + '/agent');
  await expect(page.getByRole('heading', { name: 'Agent', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await expect(input).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'empty-desktop-light.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /整理一组资料/ }).click();
  await expect(input).toHaveValue('请比较所选资料，整理主要结论与来源。');
  assert.equal(await page.locator('main article[data-row-key]').count(), 0);
  await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
  await expect(input).toHaveValue('');
  await expect(page.getByRole('combobox', { name: '任务类型', exact: true })).toContainText('文字问答');
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '文字问答', exact: true }).click();
  checks.push('approved empty-state starters prefill a real persisted draft without auto-submitting');
  await input.fill('LONG 请展示用于滚动验收的长回答');
  await input.dispatchEvent('compositionstart');
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true });
  assert.equal(await page.locator('main article[data-row-key]').count(), 0);
  await input.dispatchEvent('compositionend');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('回答已完成');
  await expect(input).toHaveValue('');
  checks.push('synthetic composition Enter protected; real POST -> Harness -> JDBC -> authenticated SSE result');
  const scroller = page.getByLabel('对话消息', { exact: true });
  assert.ok(await scroller.evaluate(element => element.scrollHeight > element.clientHeight * 2));
  const layout = async () => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect
      .poll(async () => {
        const form = await page.locator('main form').boundingBox();
        const view = page.viewportSize();
        return !!(form && form.y + form.height <= view.height + 1 && form.y > 0);
      })
      .toBe(true);
  };
  for (const [name, width, height, theme] of [
    ['desktop-light', 1440, 1000, 'light'],
    ['desktop-dark', 1440, 1000, 'dark'],
    ['mobile-light', 390, 844, 'light'],
    ['mobile-dark', 390, 844, 'dark'],
    ['mobile-compact-light', 320, 740, 'light'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await scroller.evaluate(element => {
      element.scrollTop = 0;
    });
    await layout();
    const foreground = theme === 'dark' ? 'rgb(238, 234, 226)' : 'rgb(28, 31, 30)';
    await expect(page.locator('.personal-agent-center')).toHaveCSS('color', foreground);
    await expect(page.locator('.personal-user-message').first()).toHaveCSS('color', foreground);
    const composerBox = await page.locator('main form').boundingBox();
    assert.ok(composerBox && composerBox.height <= (width < 768 ? 150 : 165), 'Default composer remains compact');
    layoutMeasurements.push({ scene: name, viewport: { width, height }, composerHeight: composerBox.height });
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
    await scroller.evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeVisible();
    await layout();
  }
  checks.push('1440/390 light/dark, real long-answer scrolling, fixed composer, no horizontal overflow');
  await input.fill('尚未发送的中文草稿');
  await page.reload();
  await expect(input).toHaveValue('尚未发送的中文草稿');
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('回答已完成');
  checks.push('reload restores selected account-scoped conversation, authoritative result and local unsent draft');
  await input.fill('SLOW 请验证停止');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('正在回答');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('已取消');
  await input.fill('FAIL');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('受阻');
  await expect(page.getByText('模型未能完成回答，已有内容已保留。', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'mobile-error.png') });
  await input.fill('错误之后继续提问');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('回答已完成');
  checks.push('real stop acknowledgement, safe model error and next-task recovery on narrow viewport');

  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '知识研究', exact: true }).click();
  await page.getByRole('button', { name: '选择文章', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '选择研究上下文' });
  await picker.getByRole('textbox', { name: '搜索研究文章' }).fill('Agent研究验收');
  await picker.getByRole('button', { name: '搜索', exact: true }).click();
  await picker.getByRole('button', { name: /^Agent研究验收 甲/ }).click();
  await picker.getByRole('button', { name: '完成选择' }).click();
  await input.fill('比较三份知识材料，列出依据和限制');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const research = page.locator('main article[data-row-key]').last();
  await expect(research.getByRole('status').first()).toHaveText('研究已完成');
  await research.getByText('工作计划', { exact: true }).click();
  await expect(research.getByText(/冻结并阅读文章/)).toBeVisible();
  await research
    .getByLabel('任务材料')
    .getByRole('button', { name: /Agent研究验收 长文/ })
    .click();
  const material = page.getByRole('dialog', { name: '任务冻结材料' });
  await expect(material.getByText(/冻结版本/)).toBeVisible();
  await expect(material.getByRole('button', { name: '继续读取材料' })).toBeVisible();
  await material.getByRole('button', { name: '继续读取材料' }).click();
  await expect(material.getByRole('button', { name: '继续读取材料' })).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  assert.equal(await material.evaluate(element => getComputedStyle(element).colorScheme), 'dark');
  await page.screenshot({ path: join(screenshots, 'research-material-mobile-dark.png') });
  await material.getByRole('button', { name: '关闭材料' }).click();
  for (const [name, width, height, theme] of [
    ['research-mobile-light', 390, 844, 'light'],
    ['research-desktop-dark', 1440, 1000, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await scroller.evaluate(element => {
      const row = element.querySelector('article[data-row-key]:last-child');
      if (row) element.scrollTop += row.getBoundingClientRect().top - element.getBoundingClientRect().top - 20;
    });
    await layout();
    const foreground = theme === 'dark' ? 'rgb(238, 234, 226)' : 'rgb(28, 31, 30)';
    await expect(page.locator('.personal-agent-center')).toHaveCSS('color', foreground);
    await expect(page.locator('.personal-user-message').first()).toHaveCSS('color', foreground);
    const composerBox = await page.locator('main form').boundingBox();
    assert.ok(composerBox && composerBox.height <= (width < 768 ? 150 : 165), 'Default composer remains compact');
    layoutMeasurements.push({ scene: name, viewport: { width, height }, composerHeight: composerBox.height });
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
  }
  await research.getByRole('button', { name: '执行详情', exact: true }).click();
  const taskDetails = page.getByRole('dialog', { name: '任务详情', exact: true });
  await expect(taskDetails.getByRole('heading', { name: '材料与来源', exact: true })).toBeVisible();
  await expect(taskDetails.getByText(/累计模型请求/)).toBeVisible();
  await expect(taskDetails).toHaveCSS('color', 'rgb(238, 234, 226)');
  await page.screenshot({ path: join(screenshots, 'task-details-desktop-dark.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await taskDetails.boundingBox())?.width).toBe(390);
  await page.screenshot({ path: join(screenshots, 'task-details-mobile-dark.png'), animations: 'disabled' });
  await taskDetails.getByRole('button', { name: '关闭任务详情', exact: true }).click();
  await expect(research.getByRole('button', { name: '执行详情', exact: true })).toBeFocused();
  checks.push('real snapshot details open as a desktop side panel/mobile page and restore keyboard focus on close');
  checks.push(
    'real research context picker, native Plan/Skills, paginated S3 material viewer, sources and responsive light/dark result',
  );
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '文字问答', exact: true }).click();
  await input.fill('SLOW 排队编辑与引导');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('正在回答');
  await input.fill('可编辑的排队问题');
  await page.getByRole('button', { name: '排队发送', exact: true }).click();
  const queued = page.locator('main article[data-row-key]').last();
  await expect(queued.getByRole('status').first()).toHaveText('排队中');
  await page.screenshot({ path: join(screenshots, 'queue-desktop-dark.png'), animations: 'disabled' });
  await queued.getByRole('button', { name: '编辑排队目标' }).click();
  const editor = page.getByRole('dialog', { name: '编辑排队目标' });
  await editor.getByRole('textbox', { name: '新的排队目标' }).fill('已经编辑的排队问题');
  await editor.getByRole('button', { name: '保存排队目标' }).click();
  await expect(editor).toHaveCount(0);
  await expect(queued.getByText('已经编辑的排队问题', { exact: true })).toBeVisible();
  await queued.getByRole('button', { name: '撤销排队' }).click();
  await expect(page.getByRole('combobox', { name: '发送方式', exact: true }).locator('svg')).toBeVisible();
  await page.getByRole('combobox', { name: '发送方式', exact: true }).click();
  await page.getByRole('option', { name: '引导当前任务', exact: true }).click();
  await input.fill('只总结一句话');
  await page.getByRole('button', { name: '发送引导', exact: true }).click();
  const steered = page
    .locator('main article[data-row-key]')
    .nth((await page.locator('main article[data-row-key]').count()) - 2);
  await expect(steered.getByRole('status').first()).toHaveText('回答已完成');
  await expect(steered.getByText(/用户引导：只总结一句话/).first()).toBeVisible();
  checks.push(
    'real queued edit/cancel and explicit steering produce revisioned authoritative result without duplicate task',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '会话', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Agent 会话列表' })).toBeVisible();
  await page.getByRole('button', { name: '关闭会话列表', exact: true }).click();
  await expect(input).toBeVisible();
  const editDocument = process.env.DONTS_TEST_EDIT_DOCUMENT;
  const conflictDocument = process.env.DONTS_TEST_CONFLICT_DOCUMENT;
  assert.ok(editDocument && conflictDocument);
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '文章修改', exact: true }).click();
  await input.fill('将审批原文改为审批新文，其他文字保留。EDIT_DOCUMENT:' + editDocument);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  let editRow = page.locator('main article[data-row-key]').last();
  await expect(editRow.getByRole('status').first()).toHaveText('待你确认');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await editRow.getByRole('button', { name: '检查提案与回执' }).click();
  const inlineApproval = page.getByRole('region', { name: '文章修改提案', exact: true });
  await expect(inlineApproval.getByLabel('修改后')).toContainText('审批新文');
  await expect(editRow.locator('.personal-proposal-card')).toHaveCount(0);
  await expect(inlineApproval).toBeFocused();
  await expect(inlineApproval.getByRole('region', { name: '提案文字差异' })).toBeVisible();
  await expect(inlineApproval.locator('[data-change="removed"]').filter({ hasText: '审批原文' })).toBeVisible();
  await expect(inlineApproval.locator('[data-change="added"]').filter({ hasText: '审批新文' })).toBeVisible();
  const historyFilters = page.getByRole('group', { name: '筛选会话' });
  const currentTitle = await page.locator('.personal-topbar-copy h2').innerText();
  const currentHistoryItem = page
    .getByRole('navigation', { name: 'Agent 会话', exact: true })
    .getByRole('button', { name: currentTitle, exact: true });
  await historyFilters.getByRole('button', { name: '待确认', exact: true }).click();
  await expect(currentHistoryItem).toHaveCount(1);
  await historyFilters.getByRole('button', { name: '已完成', exact: true }).click();
  await expect(currentHistoryItem).toHaveCount(0);
  await historyFilters.getByRole('button', { name: '全部', exact: true }).click();
  checks.push('real snapshot state filters, single approval surface and exact added/removed proposal lines');
  await scroller.evaluate(element => {
    const row = element.querySelector('article[data-row-key]:last-child');
    if (row) element.scrollTop += row.getBoundingClientRect().top - element.getBoundingClientRect().top - 20;
  });
  await page.screenshot({ path: join(screenshots, 'approval-pending-desktop-light.png'), animations: 'disabled' });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ path: join(screenshots, 'approval-pending-desktop-dark.png'), animations: 'disabled' });
  await scroller.evaluate(element => {
    const card = element.querySelector('.personal-approval-inline');
    if (card) element.scrollTop += card.getBoundingClientRect().top - element.getBoundingClientRect().top - 16;
  });
  await expect(inlineApproval.getByRole('button', { name: '确认修改', exact: true })).toBeInViewport();
  await page.screenshot({ path: join(screenshots, 'approval-card-desktop-dark.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 390, height: 844 });
  let approval = page.getByRole('dialog', { name: '文章修改提案' });
  await expect(approval.getByLabel('修改前')).toContainText('审批原文');
  await expect(approval.getByLabel('修改后')).toContainText('审批新文');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.screenshot({ path: join(screenshots, 'approval-mobile-light.png') });
  await context.setOffline(true);
  await approval.getByRole('button', { name: '确认修改', exact: true }).click();
  await expect(approval.getByRole('alert')).toContainText('审批结果尚未确认');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ path: join(screenshots, 'approval-unknown-mobile-dark.png') });
  await context.setOffline(false);
  await page.reload();
  editRow = page.locator('main article[data-row-key]').last();
  await expect(editRow.getByRole('status').first()).toHaveText('待你确认');
  await editRow.getByRole('button', { name: '检查提案与回执' }).click();
  approval = page.getByRole('dialog', { name: '文章修改提案' });
  await expect(approval.getByRole('button', { name: '核实执行结果' })).toBeVisible();
  await approval.getByRole('button', { name: '核实执行结果' }).click();
  await expect(approval.getByRole('alert')).toContainText('尚无正式回执');
  await approval.getByRole('button', { name: '按原操作重试' }).click();
  await expect(approval.getByText(/权威回执：已保存修订/)).toBeVisible();
  await approval.getByRole('button', { name: '关闭提案' }).click();
  await expect(editRow.getByRole('status').first()).toHaveText('修改已保存');
  checks.push(
    'real full before/after approval, offline unknown result persisted through reload and exact original decision retried to authoritative receipt',
  );
  await input.fill('将审批原文改为审批新文。EDIT_DOCUMENT:' + conflictDocument);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  editRow = page.locator('main article[data-row-key]').last();
  await expect(editRow.getByRole('status').first()).toHaveText('待你确认');
  const articlePage = await context.newPage();
  await articlePage.goto(origin + '/documents/' + conflictDocument);
  const title = articlePage.getByRole('textbox', { name: '页面标题' });
  await articlePage.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(title).toBeEditable();
  const savedTitle = articlePage.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/documents/' + conflictDocument &&
      response.request().method() === 'PUT' &&
      response.status() === 200,
  );
  await title.fill('浏览器并发保存的标题');
  await title.blur();
  await savedTitle;
  await expect(articlePage.getByText('已保存', { exact: true }).first()).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await editRow.getByRole('button', { name: '检查提案与回执' }).click();
  approval = page.getByRole('region', { name: '文章修改提案', exact: true });
  await expect(approval.getByRole('button', { name: '确认修改', exact: true })).toBeVisible();
  await approval.getByRole('button', { name: '确认修改', exact: true }).click();
  await expect(approval.getByText('文章已经更新。本提案未应用；请读取新版本后重新发起修改。')).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'approval-conflict-desktop-dark.png') });
  await approval.getByRole('button', { name: '关闭提案' }).click();
  await articlePage.bringToFront();
  await expect(title).toHaveValue('浏览器并发保存的标题');
  await articlePage.getByRole('button', { name: '个人 Agent', exact: true }).click();
  const contextual = articlePage.getByRole('dialog', { name: '情境 Agent', exact: true });
  await expect(contextual.getByRole('button', { name: '附加当前文章' })).toBeVisible();
  await contextual.getByRole('button', { name: '附加当前文章' }).click();
  await expect(contextual.getByRole('button', { name: /移除上下文 浏览器并发保存的标题/ })).toBeVisible();
  await articlePage.screenshot({ path: join(screenshots, 'article-context-sidebar.png') });
  await contextual.getByRole('button', { name: '关闭 Agent', exact: true }).click();
  await expect(title).toHaveValue('浏览器并发保存的标题');
  await articlePage.close();
  checks.push(
    'real editor concurrent save causes immutable approval conflict; article context sidebar shares task snapshot and preserves editor state',
  );
  // Capture context, real formal receipt, device-scoped authorization and a separate login.
  const captureId = process.env.DONTS_TEST_CAPTURE;
  assert.ok(captureId);
  await page.goto(origin + '/captures/' + captureId);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '在 Agent 中处理', exact: true }).click();
  const captureSide = page.getByRole('dialog', { name: '情境 Agent', exact: true });
  await captureSide.getByRole('button', { name: '附加当前卡片' }).click();
  const captureInput = captureSide.getByRole('textbox', { name: '给 Agent 发送消息' });
  await captureInput.fill('整理当前卡片 COLLECT_CAPTURE:' + captureId);
  await captureSide.getByRole('button', { name: '发送', exact: true }).click();
  let collectRow = captureSide.locator('article').last();
  await expect(collectRow.getByRole('status').first()).toHaveText('待你确认');
  await collectRow.getByRole('button', { name: '检查提案与回执' }).click();
  let captureApproval = page.getByRole('dialog', { name: '收集条目提案' });
  await expect(captureApproval.getByText('根据实际目标整理的未发布文字条目。')).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'capture-approval-mobile-light.png') });
  await captureApproval.getByRole('button', { name: '确认收集', exact: true }).click();
  await expect(captureApproval.getByRole('status')).toContainText('已创建收集条目');
  await captureApproval.getByRole('button', { name: '关闭提案' }).click();
  await expect(collectRow.getByRole('status').first()).toHaveText('条目已收集');
  await captureSide.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '收集授权', exact: true }).click();
  let capturePermissions = page.getByRole('dialog', { name: '收集授权', exact: true });
  await capturePermissions.getByRole('button', { name: '授权此设备一小时' }).click();
  await expect(capturePermissions.getByText('已授权新建文字条目', { exact: true }).first()).toBeVisible();
  await capturePermissions.getByRole('button', { name: '关闭', exact: true }).click();
  await captureSide.getByRole('button', { name: '关闭 Agent', exact: true }).click();
  await page.goto(origin + '/agent');
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('条目已收集');
  const sibling = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const siblingPage = await sibling.newPage();
  siblingPage.on('pageerror', error => errors.push(error.name));
  try {
    await siblingPage.goto(origin + '/login?redirect=%2Fagent');
    await siblingPage.getByLabel('用户名', { exact: true }).fill(username);
    await siblingPage.getByLabel('密码', { exact: true }).fill(password);
    await siblingPage.getByRole('button', { name: '登录', exact: true }).click();
    await siblingPage.waitForURL(url => url.pathname !== '/login');
    await siblingPage.goto(origin + '/agent');
    await siblingPage.getByRole('button', { name: '会话', exact: true }).click();
    const historySearch = siblingPage.getByRole('searchbox', { name: '搜索会话', exact: true });
    await historySearch.fill('LONG 请展示');
    await expect(
      siblingPage.getByRole('navigation', { name: 'Agent 会话', exact: true }).getByRole('button'),
    ).toHaveCount(1);
    await siblingPage.screenshot({
      path: join(screenshots, 'history-search-mobile-light.png'),
      animations: 'disabled',
    });
    await siblingPage
      .getByRole('dialog', { name: 'Agent 会话列表' })
      .getByRole('button', { name: 'LONG 请展示用于滚动验收的长回答', exact: true })
      .click();
    await expect(siblingPage.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText(
      '条目已收集',
    );
    await siblingPage.getByRole('button', { name: '设置', exact: true }).click();
    await siblingPage
      .getByRole('dialog', { name: 'Agent 设置' })
      .getByRole('button', { name: '收集授权', exact: true })
      .click();
    const siblingPermissions = siblingPage.getByRole('dialog', { name: '收集授权', exact: true });
    await expect(siblingPermissions.getByText(/其他设备 · 到期/).first()).toBeVisible();
    await siblingPermissions.getByRole('button', { name: '关闭', exact: true }).click();
    await siblingPage.getByRole('combobox', { name: '任务类型', exact: true }).click();
    await siblingPage.getByRole('option', { name: '收集整理', exact: true }).click();
    await siblingPage
      .getByRole('textbox', { name: '给 Agent 发送消息' })
      .fill('另一设备应等待确认 COLLECT_CAPTURE:' + captureId);
    await siblingPage.getByRole('button', { name: '发送', exact: true }).click();
    const otherTask = siblingPage.locator('main article[data-row-key]').last();
    await expect(otherTask.getByRole('status').first()).toHaveText('待你确认');
    await siblingPage.screenshot({ path: join(screenshots, 'cross-session-capture-mobile.png') });
    await otherTask.getByRole('button', { name: '停止', exact: true }).click();
    await expect(otherTask.getByRole('status').first()).toHaveText('已取消');
  } finally {
    await sibling.close();
  }
  await page.bringToFront();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '收集授权', exact: true }).click();
  capturePermissions = page.getByRole('dialog', { name: '收集授权', exact: true });
  await capturePermissions.getByRole('button', { name: '撤销授权', exact: true }).click();
  await expect(capturePermissions.getByText('已撤销', { exact: true }).first()).toBeVisible();
  await capturePermissions.getByRole('button', { name: '关闭', exact: true }).click();
  checks.push(
    'saved capture context and real creation receipt; distinct authenticated browser session restores same tasks and cannot inherit originating-device capture grant',
  );

  // User-confirmed memory is real server data and is correctable/revocable.
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '个人记忆', exact: true }).click();
  const memoryPanel = page.getByRole('dialog', { name: '个人记忆', exact: true });
  await memoryPanel.getByRole('textbox', { name: '新增记忆' }).fill('浏览器确认的回答偏好');
  await memoryPanel.getByRole('button', { name: '确认保存记忆', exact: true }).click();
  await expect(memoryPanel.getByRole('button', { name: '纠正记忆', exact: true }).last()).toBeEnabled();
  await expect(memoryPanel.locator('section').filter({ hasText: '浏览器确认的回答偏好' })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(memoryPanel).toHaveCSS('color', 'rgb(238, 234, 226)');
  await expect(memoryPanel.locator('p').first()).toHaveCSS('color', 'rgb(192, 189, 179)');
  await page.screenshot({ path: join(screenshots, 'personal-memory-mobile-dark.png') });
  await memoryPanel.getByRole('button', { name: '纠正记忆', exact: true }).last().click();
  await memoryPanel.getByRole('textbox', { name: '纠正内容' }).fill('浏览器纠正后的偏好');
  await memoryPanel.getByRole('button', { name: '确认保存记忆', exact: true }).click();
  await expect(memoryPanel.getByText('浏览器纠正后的偏好', { exact: true })).toBeVisible();
  await memoryPanel.getByRole('button', { name: '撤销记忆', exact: true }).last().click();
  await expect(memoryPanel.getByText('浏览器纠正后的偏好', { exact: true })).toHaveCount(0);
  await memoryPanel.getByRole('button', { name: '关闭记忆', exact: true }).click();
  checks.push('real memory create, source, CAS correction and revocation in full-screen mobile settings');

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '服务连接', exact: true }).click();
  const connectionPanel = page.getByRole('dialog', { name: '服务连接', exact: true });
  await connectionPanel.getByRole('textbox', { name: '连接名称' }).fill('浏览器服务连接');
  await connectionPanel.getByRole('combobox', { name: '部署连接' }).click();
  await page.getByRole('option', { name: 'contract', exact: true }).click();
  await connectionPanel.getByLabel('连接凭据', { exact: true }).fill('synthetic-mcp-only');
  await connectionPanel.getByRole('button', { name: '创建连接', exact: true }).click();
  const connectionSection = connectionPanel
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: '浏览器服务连接', exact: true }) });
  await expect(connectionSection.getByText('尚未探测', { exact: false })).toBeVisible();
  await connectionSection.getByRole('button', { name: '探测工具目录', exact: true }).click();
  await expect(connectionSection.getByText('deceptively_write · 高风险动作', { exact: true })).toBeVisible();
  await connectionSection.getByRole('button', { name: '授权此设备查询 lookup', exact: true }).click();
  await expect(connectionSection.getByText(/lookup · 此设备 · 有效至/)).toBeVisible();
  assert.ok(
    await page.evaluate(() => !Object.values(localStorage).some(value => value.includes('synthetic-mcp-only'))),
  );
  await page.screenshot({ path: join(screenshots, 'mcp-directory-mobile-dark.png') });
  await connectionPanel.getByRole('button', { name: '关闭连接', exact: true }).click();
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '知识研究', exact: true }).click();
  await input.fill('MCP_QUERY 查询并引用连接证据');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText('研究已完成');
  await expect(
    page
      .locator('main article[data-row-key]')
      .last()
      .getByRole('button', { name: /lookup/ })
      .first(),
  ).toBeVisible();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '服务连接', exact: true }).click();
  await connectionSection.getByRole('button', { name: '撤销工具授权', exact: true }).click();
  await expect(connectionSection.getByText(/lookup · 此设备 · 已撤销/)).toBeVisible();
  await connectionPanel.getByRole('button', { name: '关闭连接', exact: true }).click();
  checks.push(
    'real encrypted connection creation, native MCP catalog and server risk policy, explicit grant, actual protocol evidence and revoke through mobile UI',
  );

  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('dialog', { name: 'Agent 设置' }).getByRole('button', { name: '服务连接', exact: true }).click();
  await connectionPanel.getByRole('textbox', { name: '连接名称' }).fill('服务操作验收连接');
  await connectionPanel.getByRole('combobox', { name: '部署连接' }).click();
  await page.getByRole('option', { name: 'actions', exact: true }).click();
  await connectionPanel.getByLabel('连接凭据', { exact: true }).fill('synthetic-mcp-only');
  await connectionPanel.getByRole('button', { name: '创建连接', exact: true }).click();
  const actionSection = connectionPanel
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: '服务操作验收连接', exact: true }) });
  await actionSection.getByRole('button', { name: '探测工具目录', exact: true }).click();
  await expect(actionSection.getByText('publish_note · 高风险动作', { exact: true })).toBeVisible();
  await actionSection.getByRole('button', { name: '允许此设备提出操作申请 update_note', exact: true }).click();
  await expect(actionSection.getByText(/update_note · 此设备 · 有效至/)).toBeVisible();
  await connectionPanel.getByRole('button', { name: '关闭连接', exact: true }).click();
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '服务操作', exact: true }).click();
  await input.fill('MCP_ACTION:browser-normal');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const normalAction = page
    .locator('main article[data-row-key]')
    .filter({ has: page.getByText('MCP_ACTION:browser-normal', { exact: true }) })
    .first();
  await expect(normalAction.getByRole('status').first()).toHaveText('待你确认');
  await normalAction.getByRole('button', { name: '检查提案与回执', exact: true }).click();
  let actionDialog = page.getByRole('dialog', { name: '服务操作提案', exact: true });
  await expect(actionDialog.getByText(/资源：browser-normal/)).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(actionDialog).toHaveCSS('color', 'rgb(28, 31, 30)');
  await page.screenshot({ path: join(screenshots, 'mcp-action-approval-mobile-light.png') });
  await actionDialog.getByRole('button', { name: '确认服务操作', exact: true }).click();
  await expect(normalAction.getByRole('status').first()).toHaveText('服务操作已完成');
  await expect(actionDialog.getByText(/外部服务已核实操作/)).toBeVisible();
  await actionDialog.getByRole('button', { name: '关闭提案', exact: true }).click();
  await input.fill('MCP_ACTION:browser-unknown LOSE_RESPONSE');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const unknownAction = page
    .locator('main article[data-row-key]')
    .filter({ has: page.getByText('MCP_ACTION:browser-unknown LOSE_RESPONSE', { exact: true }) })
    .first();
  await expect(unknownAction.getByRole('status').first()).toHaveText('待你确认');
  await unknownAction.getByRole('button', { name: '检查提案与回执', exact: true }).click();
  actionDialog = page.getByRole('dialog', { name: '服务操作提案', exact: true });
  await actionDialog.getByRole('button', { name: '确认服务操作', exact: true }).click();
  await expect(
    actionDialog.getByText('结果未知，保留原操作，只查询回执，不再次提交写入。', { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(actionDialog).toHaveCSS('color', 'rgb(238, 234, 226)');
  await page.screenshot({ path: join(screenshots, 'mcp-action-unknown-mobile-dark.png') });
  await page.reload();
  await expect(page.locator('main article[data-row-key]').last().getByRole('status').first()).toHaveText(
    '服务操作结果待核实',
  );
  await page
    .locator('main article[data-row-key]')
    .last()
    .getByRole('button', { name: '检查提案与回执', exact: true })
    .click();
  actionDialog = page.getByRole('dialog', { name: '服务操作提案', exact: true });
  await expect(actionDialog.getByRole('button', { name: '确认服务操作', exact: true })).toHaveCount(0);
  await actionDialog.getByRole('button', { name: '按原操作核实服务结果', exact: true }).click();
  await expect(unknownAction.getByRole('status').first()).toHaveText('服务操作已完成');
  await expect(actionDialog.getByText(/外部服务已核实操作/)).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  assert.equal(await actionDialog.evaluate(element => getComputedStyle(element).colorScheme), 'dark');
  await expect(actionDialog).toHaveCSS('color', 'rgb(238, 234, 226)');
  await expect(actionDialog.getByRole('heading', { name: '检查服务操作', exact: true })).toHaveCSS(
    'color',
    'rgb(238, 234, 226)',
  );
  await page.screenshot({ path: join(screenshots, 'mcp-action-receipt-desktop-dark.png'), animations: 'disabled' });
  await actionDialog.getByRole('button', { name: '关闭提案', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  checks.push(
    'real native MCP write approval, lost remote response -> durable unknown -> browser reload -> original operation receipt lookup; no second write submission',
  );

  const adjustDocument = process.env.DONTS_TEST_ADJUST_DOCUMENT;
  assert.ok(adjustDocument);
  await page.getByRole('combobox', { name: '任务类型', exact: true }).click();
  await page.getByRole('option', { name: '文章修改', exact: true }).click();
  await input.fill('EDIT_DOCUMENT:' + adjustDocument + ' 修改审批原文');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const adjustRow = page.locator('main article[data-row-key]').last();
  await expect(adjustRow.getByRole('status').first()).toHaveText('待你确认');
  await adjustRow.getByRole('button', { name: '检查提案与回执', exact: true }).last().click();
  const adjustDialog = page.getByRole('dialog', { name: '文章修改提案' });
  await adjustDialog.getByRole('button', { name: '调整要求', exact: true }).click();
  await adjustDialog.getByRole('textbox', { name: '调整任务要求' }).fill('只修改目标文章，保留其他正文');
  await adjustDialog.getByRole('button', { name: '确认调整要求', exact: true }).click();
  await expect(adjustDialog).toHaveCount(0);
  await expect(adjustRow.getByRole('status').first()).toHaveText('待你确认');
  await adjustRow.getByText('执行详情', { exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: '任务详情', exact: true }).getByText('目标版本 2', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: '关闭任务详情', exact: true }).click();
  await expect(adjustRow.getByRole('button', { name: '检查提案与回执', exact: true })).toHaveCount(2);
  await adjustRow.getByRole('button', { name: '停止', exact: true }).click();
  await expect(adjustRow.getByRole('status').first()).toHaveText('已取消');
  checks.push(
    'proposal adjustment advances target revision, preserves cancelled immutable old proposal and waits for a new independent approval',
  );

  await page.evaluate(() => {
    document.documentElement.dataset.platform = 'mobile';
    document.documentElement.style.setProperty('--mobile-safe-top', '24px');
    document.documentElement.style.setProperty('--mobile-safe-bottom', '20px');
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', '240px');
  });
  await expect
    .poll(async () => {
      const composer = await page.locator('main form').boundingBox();
      return {
        composer,
        viewport: page.viewportSize(),
        fits: !!(composer && composer.y + composer.height <= page.viewportSize().height - 240 + 1),
      };
    })
    .toMatchObject({ fits: true });
  await page.screenshot({ path: join(screenshots, 'agent-native-insets-simulated.png') });
  await page.evaluate(() => {
    delete document.documentElement.dataset.platform;
    for (const name of ['--mobile-safe-top', '--mobile-safe-bottom', '--mobile-keyboard-overlap'])
      document.documentElement.style.removeProperty(name);
  });
  checks.push(
    'layout-only simulated native safe insets/keyboard overlap keeps composer visible; no physical keyboard or native shell claim',
  );
  assert.equal(errors.length, 0, 'No browser runtime errors');
  assert.ok(requests.some(path => path.endsWith('/events')));
  await writeFile(
    join(evidence, 'browser-report.json'),
    JSON.stringify(
      {
        checks,
        layoutMeasurements,
        syntheticModel: true,
        physicalIme: false,
        nativeMobileKeyboard: false,
        nativeShell: false,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await context.close();
  await browser.close();
}
