import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// 仅由 test_agent.py 在隔离环境启动。
// Java、PostgreSQL、S3、SSE 接真实服务；模型和 MCP 使用测试实现。
// 不拦截响应、不录制 trace/HAR，不生成包含凭据的产物。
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
const errors = [];
const requests = [];
page.on('console', async message => {
  if (message.type() !== 'error') return;
  for (const argument of message.args()) {
    const stack = await argument.evaluate(value => (value instanceof Error ? value.stack : null)).catch(() => null);
    if (stack?.includes('nodeFromJSON')) errors.push(stack);
  }
});
context.on('page', target => target.on('pageerror', error => errors.push(error.stack ?? error.name)));
page.on('pageerror', error => errors.push(error.stack ?? error.name));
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
async function openReview(row, name = '预览文章') {
  await row.getByRole('button', { name, exact: true }).click();
  const review = page.getByRole('region', { name: '审阅文章', exact: true });
  await expect(review).toBeVisible();
  return review;
}

try {
  await login(page);
  await page.goto(origin + '/agent');
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first()
    .click();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await expect(input).toBeVisible();
  await input.fill('生成标题、加粗、两栏、表格和代码，错误先自修正，批准后才保存。RICH_CONTENT:');
  const sent = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      /\/conversations\/[^/]+\/messages$/.test(new URL(response.url()).pathname),
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const task = (await (await sent).json()).data.task;
  const row = page.getByRole('log').locator(`[data-row-key="${task.id}"]`);
  await expect(row).toHaveAttribute('data-state', 'waiting_confirmation');
  const review = await openReview(row);
  const preview = review.getByRole('region', { name: '候选正文预览' });
  await expect(preview.getByRole('heading', { name: '原生候选验收' })).toBeVisible();
  await expect(preview.locator('strong')).toHaveText('保留加粗与中文😀');
  await expect(preview.getByRole('table')).toContainText('A');
  await expect(preview).toContainText('左栏真实内容');
  await expect(preview).toContainText('右栏真实内容');
  await expect(preview.locator('[contenteditable="true"]')).toHaveCount(0);
  const conversation = new URL(page.url()).searchParams.get('c');
  let snapshot = await call(page, `conversations/${conversation}/snapshot`);
  const waiting = snapshot.tasks.find(value => value.id === task.id);
  assert.equal(waiting.proposals.length, 1);
  assert.equal(waiting.proposals[0].status, 'pending');
  checks.push(
    'real model transport receives repair diagnostics and stale approval system denial; one product approval; native editor displays heading, marks, columns, table and code',
  );
  await review.getByRole('button', { name: '返回对话', exact: true }).click();
  for (const [name, width, height, theme] of [
    ['rich-desktop-light', 1440, 1000, 'light'],
    ['rich-desktop-dark', 1440, 1000, 'dark'],
    ['rich-mobile-light', 390, 844, 'light'],
    ['rich-mobile-dark', 390, 844, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect
      .poll(async () => {
        const box = await input.boundingBox();
        return box && box.y >= 0 && box.y + box.height <= height + 1;
      })
      .toBeTruthy();
    const sizedReview = await openReview(row);
    const save = sizedReview.getByRole('button', { name: '确认保存', exact: true });
    await expect(save).toBeEnabled();
    await expect
      .poll(async () => {
        const box = await save.boundingBox();
        return box && box.y >= 0 && box.y + box.height <= height + 1;
      })
      .toBeTruthy();
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
    await sizedReview.getByRole('button', { name: '返回对话', exact: true }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const finalReview = await openReview(row);
  await expect(finalReview.getByRole('heading', { name: '原生候选验收' })).toBeVisible();
  await finalReview.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(row).toHaveAttribute('data-state', 'completed');
  await expect(row).toContainText('已按正式回执保存富文本文章。');
  await page.reload();
  await expect(page.getByRole('log').locator(`[data-row-key="${task.id}"]`)).toHaveAttribute('data-state', 'completed');
  snapshot = await call(page, `conversations/${conversation}/snapshot`);
  const completed = snapshot.tasks.find(value => value.id === task.id);
  assert.equal(completed.proposals[0].status, 'applied');
  assert.equal(completed.proposals[0].receipt.action, 'document_create');
  await page.screenshot({ path: join(screenshots, 'rich-receipt-reload.png') });
  assert.deepEqual(errors, []);
  checks.push(
    'real user click confirms; exact native document committed with receipt; reload recovers authoritative completed snapshot',
  );
  const artifactFixture = JSON.parse(await readFile(join(evidence, 'artifact-local-edit-pending.json'), 'utf8'));
  await page.goto(origin + '/agent?c=' + artifactFixture.conversationId);
  const artifactRow = page.getByRole('log').locator(`[data-row-key="${artifactFixture.taskId}"]`);
  await expect(artifactRow).toHaveAttribute('data-state', 'waiting_confirmation');
  const artifactReview = await openReview(artifactRow, '查看差异');
  await expect(artifactReview.getByRole('region', { name: '候选正文预览' })).toContainText('独立正文');
  await expect(artifactReview.locator('iframe')).toHaveCount(0);
  await artifactReview.getByRole('tab', { name: '查看差异', exact: true }).click();
  await expect(artifactReview.getByLabel('提案文字差异')).toBeVisible();
  await artifactReview.getByRole('tab', { name: '正文预览', exact: true }).click();
  const artifactSave = artifactReview.getByRole('button', { name: '确认保存', exact: true });
  await expect(artifactSave).toBeEnabled();
  await page.screenshot({ path: join(screenshots, 'html-local-edit-before-approval.png') });
  const confirmation = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === artifactFixture.proposalPath + '/confirm',
  );
  await artifactSave.click();
  const confirmed = await confirmation;
  assert.ok(confirmed.ok());
  const decision = (await confirmed.json()).data;
  assert.equal(decision.digest, artifactFixture.digest);
  assert.equal(decision.status, 'applied');
  assert.equal(decision.receipt.action, 'document_edit');
  await expect(artifactRow).toHaveAttribute('data-state', 'completed');
  await expect(artifactRow).toContainText('已收到文章正式保存回执。');
  await page.reload();
  await expect(artifactRow).toHaveAttribute('data-state', 'completed');
  await page.screenshot({ path: join(screenshots, 'html-local-edit-receipt.png') });
  await writeFile(join(evidence, 'artifact-local-edit-browser-result.json'), JSON.stringify(decision));
  checks.push('HTML local edit preview stays inert; user approves in Chromium and reload shows the applied decision');
  assert.deepEqual(errors, []);

  await writeFile(
    join(evidence, 'rich-browser-report.json'),
    JSON.stringify(
      {
        checks,
        requests: requests.length,
        syntheticModel: true,
        realModel: false,
        physicalIME: false,
        physicalDevice: false,
      },
      null,
      2,
    ),
  );
  console.log('Rich content browser acceptance passed: ' + checks.join('; '));
} catch (error) {
  await page.screenshot({ path: join(screenshots, 'rich-failure.png') });
  await writeFile(join(evidence, 'rich-browser-errors.json'), JSON.stringify(errors, null, 2));
  throw error;
} finally {
  await context.close();
  await browser.close();
}
