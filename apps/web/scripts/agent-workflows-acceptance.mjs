import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { assertDiagramRendered } from './agent-diagram-evidence.mjs';
import { assertToolDetailLoaded } from './agent-execution-evidence.mjs';

const expect = playwrightExpect.configure({ timeout: 25000 });
const origin = new URL(process.env.DONTS_TEST_ORIGIN);
assert.equal(origin.hostname, '127.0.0.1');
const caseName = process.env.DONTS_TEST_WORKFLOW_CASE;
const index = Number(process.env.DONTS_TEST_WORKFLOW_RUN);
assert.ok(['note', 'link', 'mermaid', 'drawio', 'chat'].includes(caseName) && index >= 1 && index <= 3);
const source = process.env.DONTS_TEST_WORKFLOW_SOURCE_ID;
const block = process.env.DONTS_TEST_WORKFLOW_BLOCK_ID;
const directory = process.env.DONTS_TEST_EVIDENCE;
const name = `${caseName}-${index}`;
const report = {};
const reportPath = join(directory, `${name}-browser.json`);
const screenshots = join(directory, 'screenshots');
await mkdir(screenshots, { recursive: true });
const capture = caseName === 'note' || caseName === 'link';
const diagram = caseName === 'mermaid' || caseName === 'drawio';
const route = capture ? `/captures/${source}` : diagram ? `/documents/${source}` : '/agent';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => {
  const fetchRequest = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (
      url.origin === location.origin &&
      method === 'POST' &&
      /^\/api\/v1\/agent\/conversations\/[^/]+\/messages$/.test(url.pathname)
    ) {
      const body =
        typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.clone().text() : '';
      if (body) sessionStorage.setItem('workflow-acceptance-submission', body);
    }
    return fetchRequest(input, init);
  };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', failure => errors.push(failure.name));
const requestTask = response =>
  /\/api\/v1\/agent\/conversations\/[^/]+\/messages$/.test(new URL(response.url()).pathname) &&
  response.request().method() === 'POST';

async function showConversation(id) {
  await page.goto(new URL('/agent?c=' + encodeURIComponent(id), origin).href);
  return page.getByRole('log', { name: 'Agent 对话' }).locator(`[data-row-key="${report.taskId}"]`);
}

try {
  report.stage = 'login';
  await page.goto(new URL('/login?redirect=%2Fagent', origin).href);
  await page.getByLabel('用户名', { exact: true }).fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).waitFor();
  const [login] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/login'),
    page.evaluate(password => {
      const field = document.querySelector('#login-password');
      try {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, password);
        field.form.requestSubmit();
      } finally {
        field.value = '';
      }
    }, process.env.DONTS_TEST_PASSWORD),
  ]);
  report.loginStatus = login.status();
  assert.equal(report.loginStatus, 200);
  await page.waitForURL(url => url.pathname === '/agent');
  await page.goto(new URL(route, origin).href);
  report.stage = 'entry';
  const started = Date.now();
  let submitted;
  if (capture) {
    await page.getByRole('button', { name: '用 Agent 整理', exact: true }).click();
    [submitted] = await Promise.all([
      page.waitForResponse(requestTask),
      page.getByRole('button', { name: '开始整理', exact: true }).click(),
    ]);
  } else {
    if (diagram) {
      await page.locator(`.tiptap [data-blockid="${block}"]`).first().hover();
      await page.getByRole('button', { name: '块操作', exact: true }).click();
      await page.getByRole('menuitem', { name: '让 Agent 改图', exact: true }).click();
      await expect(page.getByText('修改选定图表', { exact: true })).toBeVisible();
    } else {
      await page.getByRole('button', { name: '新对话', exact: true }).first().click();
    }
    const prompt =
      caseName === 'mermaid'
        ? '把 MySQL 图改成紧凑的四层垂直布局，中文标签，只改这张图。'
        : caseName === 'drawio'
          ? '在原有客户端之后加一个 SQL 服务节点，用箭头连接，使用中文标签。只改这张图。'
          : '一句话回答 1+1 等于几';
    await page.getByRole('textbox', { name: '给 Agent 发送消息' }).fill(prompt);
    [submitted] = await Promise.all([
      page.waitForResponse(requestTask),
      page.getByRole('button', { name: '发送', exact: true }).click(),
    ]);
  }
  assert.equal(submitted.status(), 200);
  const submittedTask = (await submitted.json()).data.task;
  report.taskId = submittedTask.id;
  report.conversationId = submittedTask.conversationId;
  report.submission = await page.evaluate(() => JSON.parse(sessionStorage.getItem('workflow-acceptance-submission')));
  report.stage = 'preparing';
  const row = await showConversation(report.conversationId);
  const expected = caseName === 'chat' ? 'completed' : 'waiting_confirmation';
  await expect
    .poll(() => row.getAttribute('data-state', { timeout: 1500 }).catch(() => null), {
      timeout: 300000,
      intervals: [200, 500, 1200],
    })
    .toMatch(new RegExp(`^(${expected}|blocked|failed|cancelled)$`));
  report.status = await row.getAttribute('data-state');
  assert.equal(report.status, expected);
  report.firstReviewSeconds = (Date.now() - started) / 1000;
  if (caseName !== 'chat') {
    const snapshotPath = `/api/v1/agent/conversations/${report.conversationId}/snapshot`;
    const [snapshotResponse] = await Promise.all([
      page.waitForResponse(result => new URL(result.url()).pathname === snapshotPath && result.ok()),
      page.reload(),
    ]);
    const snapshot = (await snapshotResponse.json()).data;
    const before = snapshot.tasks.find(item => item.id === report.taskId);
    assert.equal(before.status, 'waiting_confirmation');
    assert.equal(before.proposals.length, 1);
    report.proposalId = before.proposals[0].id;
    report.beforeModelRequests = before.modelRequests;
    if (caseName === 'link') {
      report.stage = 'execution_details';
      const steps = row.getByRole('group', { name: '执行步骤', exact: true });
      await steps.locator('summary').first().click();
      const extract = steps.locator('details details').filter({ hasText: '提取网页' });
      await extract.locator('summary').click();
      await assertToolDetailLoaded(extract);
      await expect(extract.locator('pre').first()).toContainText('https://usemagpie.ai/zh/');
      await page.screenshot({ path: join(screenshots, `${name}-extract.png`), animations: 'disabled' });
    }
    report.stage = 'review';
    await row.getByRole('button', { name: capture ? '审阅草稿' : '审阅图表', exact: true }).click();
    const review = page.getByRole('region', { name: '审阅文章', exact: true });
    const preview = review.getByRole('region', { name: '候选正文预览', exact: true });
    await expect(preview).toBeVisible();
    if (caseName === 'mermaid') {
      await assertDiagramRendered(preview);
      await expect(preview).not.toContainText('这一段在图表');
      await review.getByRole('tab', { name: '原图', exact: true }).click();
      await assertDiagramRendered(review.getByRole('region', { name: '原图预览' }));
      await review.getByRole('tab', { name: '修改后', exact: true }).click();
    }
    if (caseName === 'drawio') {
      await expect(preview.locator('img').first()).toBeVisible();
    }
    if (diagram && index === 1) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
      });
      await expect(preview).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: join(screenshots, `${name}-narrow-dark.png`), animations: 'disabled' });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light';
      });
    }
    const confirm = review.getByRole('button', { name: capture ? '创建文章' : '保存修改', exact: true });
    await expect(confirm).toBeEnabled();
    await page.screenshot({ path: join(screenshots, `${name}-review.png`), animations: 'disabled' });
    report.stage = 'confirm';
    if (caseName === 'link' && index === 2) {
      await page.route(
        `**/api/v1/agent/proposals/${report.proposalId}/confirm`,
        async request => {
          const result = await request.fetch();
          report.confirmationResponseLost = result.ok();
          await request.abort('failed');
        },
        { times: 1 },
      );
    }
    await confirm.click();
    await expect(row).toHaveAttribute('data-state', 'completed', { timeout: 45000 });
    await page.reload();
    await expect(row).toHaveAttribute('data-state', 'completed');
    await expect(row.getByText(capture ? '已创建文章' : '已保存修改', { exact: true })).toBeVisible();
    await expect(row.getByRole('region', { name: '来源', exact: true })).not.toBeVisible();
    await page.screenshot({ path: join(screenshots, `${name}-completed.png`), animations: 'disabled' });
    await row.locator('a[href^="/documents/"]').last().click();
    await page.waitForURL(url => url.pathname.startsWith('/documents/'));
    if (diagram) {
      await expect(page.getByText('这一段在图表之前，必须保留。', { exact: true })).toBeVisible();
      await expect(page.getByText('这一段在图表之后，也必须保留。', { exact: true })).toBeVisible();
      if (caseName === 'mermaid') await assertDiagramRendered(page.locator('.tiptap').first());
    }
    await page.screenshot({ path: join(screenshots, `${name}-article.png`), animations: 'disabled' });
  }
  report.stage = 'done';
  assert.deepEqual(errors, []);
} catch (failure) {
  await page
    .evaluate(() => {
      const password = document.querySelector('#login-password');
      if (password) password.value = '';
    })
    .catch(() => {});
  if (report.stage !== 'login') {
    await page.screenshot({ path: join(screenshots, `${name}-failure.png`), animations: 'disabled' }).catch(() => {});
  }
  console.error(`${name} failed at ${report.stage}: ${failure.name}`);
  if (report.stage !== 'login') console.error(failure.message);
  process.exitCode = 1;
} finally {
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
