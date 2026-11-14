import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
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
  await page.goto(origin + '/settings?section=models&returnTo=/agent');
  await expect(page.getByRole('heading', { name: '模型服务', exact: true })).toBeVisible();
  const form = page.getByRole('form', { name: '模型服务配置' });
  await expect(form.getByText('Responses API', { exact: true })).toBeVisible();
  await expect(form.getByLabel('API Key', { exact: true })).toHaveValue('');
  await form.getByLabel('模型名称', { exact: true }).fill('ui-personal');
  await form.getByLabel('API Key', { exact: true }).fill('synthetic-ui-key');
  await form.getByRole('switch', { name: '显示推理摘要', exact: true }).click();
  const saved = page.waitForResponse(
    response =>
      response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/v1/agent/model-settings',
  );
  await form.getByRole('button', { name: '保存配置', exact: true }).click();
  const result = (await (await saved).json()).data;
  assert.equal(result.hasApiKey, true);
  assert.equal(result.reasoningSummary, true);
  assert.ok(!('apiKey' in result) && !('credential' in result));
  await expect(form.getByLabel('API Key', { exact: true })).toHaveValue('');
  await expect(form.getByText('已保存，新的任务将使用此配置。')).toBeVisible();
  for (const [name, width, height, theme] of [
    ['model-settings-desktop-light', 1440, 1000, 'light'],
    ['model-settings-desktop-dark', 1440, 1000, 'dark'],
    ['model-settings-mobile-light', 390, 844, 'light'],
    ['model-settings-mobile-dark', 390, 844, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await form.getByLabel('模型名称', { exact: true }).fill('local-unsaved-model');
  await form.getByLabel('API Key', { exact: true }).fill('ui-unsaved-private-key');
  const current = await call(page, 'model-settings');
  await call(
    page,
    'model-settings',
    {
      operationId: crypto.randomUUID(),
      baseRevision: current.revision,
      baseUrl: current.baseUrl,
      modelName: 'ui-remote',
      enabled: true,
      reasoningSummary: current.reasoningSummary,
      apiKey: null,
    },
    'PUT',
  );
  await form.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('其他设备');
  await expect(form.getByLabel('模型名称', { exact: true })).toHaveValue('local-unsaved-model');
  await page.screenshot({ path: join(screenshots, 'model-settings-conflict.png'), animations: 'disabled' });
  await context.setOffline(true);
  await form.getByRole('button', { name: '重新加载当前配置', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('重新加载失败');
  await expect(form.getByLabel('模型名称', { exact: true })).toHaveValue('local-unsaved-model');
  await expect(form.getByLabel('API Key', { exact: true })).toHaveValue('ui-unsaved-private-key');
  await page.screenshot({ path: join(screenshots, 'model-settings-reload-offline.png'), animations: 'disabled' });
  await context.setOffline(false);
  await form.getByRole('button', { name: '重新加载当前配置', exact: true }).click();
  await expect(form.getByLabel('模型名称', { exact: true })).toHaveValue('ui-remote');
  await expect(form.getByLabel('API Key', { exact: true })).toHaveValue('');
  await page.goto(origin + '/agent');
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first()
    .click();
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).fill('MODEL_SETTINGS_UI: 请简短回答。');
  const sent = page.waitForResponse(
    response =>
      response.request().method() === 'POST' && /\/conversations\/[^/]+\/tasks$/.test(new URL(response.url()).pathname),
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const task = (await (await sent).json()).data;
  await expect(page.getByRole('log').locator(`[data-row-key="${task.id}"]`)).toHaveAttribute(
    'data-state',
    'completed',
    { timeout: 45000 },
  );
  const model = (await call(page, 'models'))[0];
  assert.equal(model.name, 'ui-remote');
  assert.equal(task.modelId, model.id);
  assert.equal(model.apiStyle, 'responses');
  const conversation = new URL(page.url()).searchParams.get('c');
  const snapshot = await call(page, `conversations/${conversation}/snapshot`);
  assert.ok(!JSON.stringify(snapshot).includes('synthetic-ui-key'));
  checks.push(
    'real settings save clears password and has no secret response; light/dark narrow screen; concurrent CAS and failed offline reload retain draft/key until a successful explicit reload; next actual Responses task uses saved owner model',
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'model-settings-browser-report.json'),
    JSON.stringify(
      { checks, syntheticModel: true, realModelVerified: false, physicalIME: false, physicalDevice: false },
      null,
      2,
    ),
  );
  console.log('Model settings browser acceptance passed: ' + checks.join('; '));
} catch (error) {
  await page
    .screenshot({ path: join(screenshots, 'model-settings-failure.png'), animations: 'disabled' })
    .catch(() => {});
  throw error;
} finally {
  await context.close();
  await browser.close();
}
