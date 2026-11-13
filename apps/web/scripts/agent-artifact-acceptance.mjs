import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// Invoked only by the isolated server test_agent.py: real Java/PG/S3/SSE,
// explicitly synthetic model/MCP; no interception, trace, HAR or credential artifacts.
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
async function call(target, path, body, method = 'POST') {
  return target.evaluate(
    async ({ path, body, method }) => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      const response = await authenticatedFetch(
        path.startsWith('/') ? path : '/api/v1/agent/' + path,
        body === undefined
          ? {}
          : {
              method,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            },
      );
      if (!response.ok) throw new Error('Acceptance API failed: ' + response.status);
      return (await response.json()).data;
    },
    { path, body, method },
  );
}
try {
  await login(page);
  await page.goto(origin + '/agent');
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first()
    .click();
  await page
    .getByRole('textbox', { name: '给 Agent 发送消息' })
    .fill('生成Mermaid、完整多页draw.io及HTML，错误自动修正，批准后才保存。ARTIFACT_CONTENT:');
  const sent = page.waitForResponse(
    response =>
      response.request().method() === 'POST' && /\/conversations\/[^/]+\/tasks$/.test(new URL(response.url()).pathname),
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const task = (await (await sent).json()).data;
  const row = page.getByRole('log').locator(`[data-row-key="${task.id}"]`);
  await expect(row).toHaveAttribute('data-state', 'waiting_confirmation', { timeout: 100000 });
  const reports = row.getByRole('region', { name: '作品校验与完整预览' });
  await expect(reports.getByText('整图替换 · 共 2 页')).toBeVisible();
  await expect(reports.getByRole('img', { name: '第二页', exact: true })).toBeVisible();
  await expect
    .poll(() =>
      reports.getByRole('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0)),
    )
    .toBe(true);
  await expect(row.getByRole('button', { name: '应用到页面', exact: true })).toBeEnabled();
  assert.equal(await row.locator('iframe').count(), 0, 'HTML must remain paused before explicit activation');
  await reports
    .getByRole('heading', { name: 'draw.io 完整图源', exact: true })
    .locator('..')
    .locator('..')
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(screenshots, 'artifact-drawio-all-pages.png'), animations: 'disabled' });
  await context.setOffline(true);
  await reports.getByRole('button', { name: '查看完整源码', exact: true }).first().click();
  await expect(reports.getByRole('alert')).toContainText('无法加载完整源码');
  await expect(row.getByRole('button', { name: '应用到页面', exact: true })).toBeDisabled();
  await page.screenshot({ path: join(screenshots, 'artifact-source-offline.png'), animations: 'disabled' });
  await context.setOffline(false);
  await reports.getByRole('button', { name: '重新加载完整源码', exact: true }).click();
  for (let index = 0; index < 2; index++)
    await reports.getByRole('button', { name: '查看完整源码', exact: true }).first().click();
  await expect(row.getByRole('button', { name: '应用到页面', exact: true })).toBeEnabled();
  checks.push(
    'real browser offline source failure blocks approval; restore network and explicit retry recover original preview',
  );
  await expect(reports.getByLabel('完整作品源码')).toHaveCount(3);
  const htmlBlock = row.locator('.html-embed-block');
  await htmlBlock.scrollIntoViewIfNeeded();
  await htmlBlock.getByRole('button', { name: 'HTML 更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '重新运行预览', exact: true }).click();
  await expect(htmlBlock.locator('iframe')).toHaveAttribute('sandbox', /allow-scripts/);
  await expect
    .poll(() => htmlBlock.locator('iframe').evaluate(frame => frame.getAttribute('sandbox')))
    .not.toContain('allow-same-origin');
  await expect
    .poll(() =>
      htmlBlock
        .locator('iframe')
        .contentFrame()
        .frameLocator('iframe')
        .locator('body')
        .getAttribute('data-artifact-ran'),
    )
    .toBe('yes');
  await page.screenshot({ path: join(screenshots, 'artifact-html-explicit-runtime.png'), animations: 'disabled' });
  checks.push(
    'HTML executes only after explicit menu action inside nested opaque sandbox and pauses without leaving runtime frames',
  );
  await htmlBlock.getByRole('button', { name: 'HTML 更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '暂停预览', exact: true }).click();
  await expect(htmlBlock.locator('iframe')).toHaveCount(0);

  await expect(reports).toContainText('仅核实源码结构与声明');
  checks.push(
    'actual Mermaid and every draw.io PNG loaded through authorized assets; all complete sources available; HTML remains paused',
  );
  for (const [name, width, height, theme] of [
    ['artifact-desktop-light', 1440, 1000, 'light'],
    ['artifact-desktop-dark', 1440, 1000, 'dark'],
    ['artifact-mobile-light', 390, 844, 'light'],
    ['artifact-mobile-dark', 390, 844, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect
      .poll(async () => {
        const box = await page.locator('main form').boundingBox();
        return box && box.y >= 0 && box.y + box.height <= height + 1;
      })
      .toBeTruthy();
    await reports.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const conversation = new URL(page.url()).searchParams.get('c');
  await page.reload();
  await expect(row).toHaveAttribute('data-state', 'waiting_confirmation');
  await expect(reports.getByText('整图替换 · 共 2 页')).toBeVisible();
  const snapshot = await call(page, `conversations/${conversation}/snapshot`);
  assert.equal(snapshot.tasks.find(t => t.id === task.id).proposals.length, 1);
  await row.getByRole('button', { name: '应用到页面', exact: true }).click();
  await expect(row).toHaveAttribute('data-state', 'completed', { timeout: 45000 });
  const completed = await call(page, `conversations/${conversation}/snapshot`);
  const receipt = completed.tasks.find(t => t.id === task.id).proposals[0].receipt;
  assert.equal(receipt.action, 'document_create');
  checks.push(
    'refresh restores same one proposal, real confirmation and receipt complete task; responsive light/dark composer remains fixed',
  );

  const document = await call(page, '/api/v1/documents/' + receipt.targetId);
  await page
    .getByRole('textbox', { name: '给 Agent 发送消息' })
    .fill('整体替换三类作品，保持块身份和标题。ARTIFACT_CONTENT: ARTIFACT_REPLACE:' + document.id);
  const replaceSent = page.waitForResponse(
    response =>
      response.request().method() === 'POST' && /\/conversations\/[^/]+\/tasks$/.test(new URL(response.url()).pathname),
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const replacement = (await (await replaceSent).json()).data;
  const replacementRow = page.getByRole('log').locator(`[data-row-key="${replacement.id}"]`);
  await expect(replacementRow).toHaveAttribute('data-state', 'waiting_confirmation', { timeout: 100000 });
  await expect(replacementRow.getByRole('button', { name: '应用到页面', exact: true })).toBeEnabled();
  await call(
    page,
    '/api/v1/documents/' + document.id,
    { baseRevision: document.revision, title: '并发保存保留', content: document.content },
    'PUT',
  );
  await replacementRow.getByRole('button', { name: '应用到页面', exact: true }).click();
  await expect(replacementRow.getByRole('alert')).toContainText('页面已被修改，原提案未应用。');
  await page.screenshot({ path: join(screenshots, 'artifact-approval-conflict.png'), animations: 'disabled' });
  await page.reload();
  await expect(replacementRow.getByRole('alert')).toContainText('页面已被修改，原提案未应用。');
  const unchanged = await call(page, '/api/v1/documents/' + document.id);
  assert.deepEqual(unchanged.content, document.content);
  assert.equal(unchanged.title, '并发保存保留');
  checks.push(
    'real concurrent document save produces persisted approval conflict; refresh retains conflict and does not overwrite current content',
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'artifact-browser-report.json'),
    JSON.stringify(
      { checks, syntheticModel: true, realRenderer: true, physicalIME: false, physicalDevice: false },
      null,
      2,
    ),
  );
  console.log('Artifact browser acceptance passed: ' + checks.join('; '));
} catch (error) {
  await page.screenshot({ path: join(screenshots, 'artifact-failure.png') });
  await writeFile(join(evidence, 'artifact-browser-errors.json'), JSON.stringify(errors, null, 2));
  throw error;
} finally {
  await context.close();
  await browser.close();
}
