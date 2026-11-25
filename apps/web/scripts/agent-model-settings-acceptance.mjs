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
await page.addInitScript(() => {
  const original = window.fetch.bind(window);
  window.__profileWrites = [];
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST' && new URL(request.url).pathname === '/api/v1/agent/model-profiles') {
      const body = await request.clone().json();
      window.__profileWrites.push({ operationId: body.operationId, name: body.name });
    }
    return original(input, init);
  };
});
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
  const provider = JSON.parse(
    await readFile(join(evidence, 'model-settings-report.json'), 'utf8'),
  ).syntheticProviderOrigin;
  assert.equal(new URL(provider).hostname, '127.0.0.1');
  await page.getByRole('button', { name: '添加服务商', exact: true }).click();
  await page.getByLabel('名称', { exact: true }).fill('ui-provider');
  await page.getByLabel('API 基础地址', { exact: true }).fill(provider);
  await page.getByLabel('API Key', { exact: true }).fill('synthetic-ui-key');
  await page.getByRole('button', { name: '保存服务商', exact: true }).click();
  const savedModels = page.getByRole('group', { name: `ui-provider · ${provider}`, exact: true });
  await expect(savedModels).toBeVisible();
  const add = savedModels.getByRole('button', { name: '添加模型', exact: true });
  await expect(add).toBeEnabled();
  const fillProfile = async name => {
    await page.getByLabel('名称', { exact: true }).fill(name);
    await page.getByLabel('模型标识', { exact: true }).fill(name);
  };
  await add.click();
  await fillProfile('ui-profile-a');
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect(add).toBeEnabled();
  await expect(page.getByText('ui-profile-a', { exact: true })).toBeVisible();
  let dropped = false;
  await page.route('**/api/v1/agent/model-profiles', async route => {
    if (route.request().method() === 'POST' && !dropped) {
      dropped = true;
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort('failed');
    } else await route.continue();
  });
  await add.click();
  await fillProfile('ui-profile-b');
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect(page.getByRole('button', { name: '核实并重试', exact: true })).toBeVisible();
  const writes = await page.evaluate(() => window.__profileWrites);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('synthetic-ui-key')), false);
  await page.reload();
  await page.getByRole('button', { name: '恢复未确认保存' }).click();
  await expect(page.getByLabel('名称', { exact: true })).toHaveValue('ui-profile-b');
  await page.getByRole('button', { name: '核实并重试', exact: true }).click();
  await expect(add).toBeEnabled();
  writes.push(...(await page.evaluate(() => window.__profileWrites)));
  const bWrites = writes.filter(write => write.name === 'ui-profile-b');
  assert.equal(bWrites.length, 2);
  assert.equal(bWrites[0].operationId, bWrites[1].operationId);
  const bRow = savedModels.getByText('ui-profile-b', { exact: true }).locator('..').locator('..');
  await bRow.getByRole('button', { name: '设为默认', exact: true }).click();
  await expect(bRow.getByText(/· 默认/)).toBeVisible();
  for (const [name, width, height, theme] of [
    ['model-settings-desktop-light', 1440, 1000, 'light'],
    ['model-settings-desktop-dark', 1440, 1000, 'dark'],
    ['model-settings-mobile-light', 390, 844, 'light'],
    ['model-settings-mobile-dark', 390, 844, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await bRow.getByRole('button', { name: '编辑', exact: true }).click();
  const saved = page.waitForRequest(
    request => request.method() === 'PUT' && /\/model-profiles\/[^/]+$/.test(new URL(request.url()).pathname),
  );
  await page.getByLabel('名称', { exact: true }).fill('ui-profile-b-edited');
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  assert.equal('apiKey' in (await saved).postDataJSON(), false);
  await expect(add).toBeEnabled();
  const editedRow = savedModels.getByText('ui-profile-b-edited', { exact: true }).locator('..').locator('..');
  await editedRow.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByLabel('模型标识', { exact: true }).fill('local-unsaved-model');
  let editedProfileId;
  const secondContext = await browser.newContext();
  try {
    const secondPage = await secondContext.newPage();
    await login(secondPage);
    const catalog = await call(secondPage, 'model-profiles');
    const profile = catalog.items.find(item => item.name === 'ui-profile-b-edited');
    assert.ok(profile && !('apiKey' in profile) && !('credential' in profile));
    editedProfileId = profile.id;
    await call(
      secondPage,
      `model-profiles/${profile.id}`,
      {
        operationId: crypto.randomUUID(),
        baseRevision: profile.revision,
        name: profile.name,
        providerId: profile.providerId,
        modelName: 'ui-remote',
        enabled: profile.enabled,
        reasoningSummary: profile.reasoningSummary,
        reasoningEffort: profile.options.reasoningEffort,
        maxOutputTokens: profile.options.maxOutputTokens,
        requestTimeoutSeconds: profile.options.requestTimeoutSeconds,
        supportedEfforts: profile.supportedEfforts,
        supportsVision: profile.supportsVision,
      },
      'PUT',
    );
  } finally {
    await secondContext.close();
  }
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('其他设备');
  await expect(page.getByLabel('模型标识', { exact: true })).toHaveValue('local-unsaved-model');
  await page.screenshot({ path: join(screenshots, 'model-settings-conflict.png'), animations: 'disabled' });
  await context.setOffline(true);
  await page.getByRole('button', { name: '重新加载当前配置', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '读取失败' })).toBeVisible();
  await expect(page.getByLabel('模型标识', { exact: true })).toHaveValue('local-unsaved-model');
  await page.screenshot({ path: join(screenshots, 'model-settings-reload-offline.png'), animations: 'disabled' });
  await context.setOffline(false);
  await page.getByRole('button', { name: '重新加载当前配置', exact: true }).click();
  await expect(page.getByLabel('模型标识', { exact: true })).toHaveValue('ui-remote');
  await page.goto(origin + '/agent');
  await page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first()
    .click();
  const messageText = 'MODEL_SETTINGS_UI: 请简短回答。';
  let releaseCreate;
  let createSeen;
  const createStarted = new Promise(resolve => {
    createSeen = resolve;
  });
  const createGate = new Promise(resolve => {
    releaseCreate = resolve;
  });
  await page.route('**/api/v1/agent/conversations', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    createSeen();
    await createGate;
    await route.continue();
  });
  let releaseReply;
  let replySeen;
  const replyStarted = new Promise(resolve => {
    replySeen = resolve;
  });
  const replyGate = new Promise(resolve => {
    releaseReply = resolve;
  });
  const sentOperations = [];
  await page.route('**/api/v1/agent/conversations/*/messages', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const operationId = route.request().postDataJSON().operationId;
    sentOperations.push(operationId);
    const response = await route.fetch();
    replySeen(operationId);
    await replyGate;
    await route.fulfill({ response });
  });
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).fill(messageText);
  const sent = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      /\/conversations\/[^/]+\/messages$/.test(new URL(response.url()).pathname),
  );
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).press('Enter');
  await createStarted;
  const log = page.getByRole('log', { name: 'Agent 对话' });
  await expect(log.getByText(messageText, { exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeFocused();
  await page.keyboard.type('next draft');
  releaseCreate();
  const firstOperation = await replyStarted;
  await expect(log.locator(`[data-row-key="${firstOperation}"]`)).toHaveCount(0);
  await expect(log.getByText(messageText, { exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('next draft');
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeFocused();
  await page.keyboard.type(' plus');
  await page.keyboard.press('Enter');
  await expect(log.getByText('next draft plus', { exact: true })).toHaveCount(1);
  await page.keyboard.type('third draft');
  releaseReply();
  const accepted = (await (await sent).json()).data;
  assert.ok(accepted.userMessage?.id);
  await expect.poll(() => sentOperations.length).toBe(2);
  assert.notEqual(sentOperations[0], sentOperations[1]);
  await expect.poll(() => new URL(page.url()).searchParams.get('c')).toBeTruthy();
  const conversation = new URL(page.url()).searchParams.get('c');
  await expect(log.getByText(messageText, { exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('third draft');
  let snapshot;
  await expect
    .poll(
      async () => {
        snapshot = await call(page, `conversations/${conversation}/snapshot`);
        return (
          snapshot.tasks.some(
            task =>
              task.triggerMessageId === accepted.userMessage.id &&
              task.modelId === editedProfileId &&
              task.status === 'completed',
          ) ||
          snapshot.messages.some(message => message.role === 'assistant' && message.usage?.modelId === editedProfileId)
        );
      },
      { timeout: 45000 },
    )
    .toBe(true);
  await expect(log.getByText(messageText, { exact: true })).toHaveCount(1);
  assert.ok(!JSON.stringify(snapshot).includes('synthetic-ui-key'));
  checks.push(
    'provider and model save; lost-response replay preserves operation ID; key absent from local storage and task snapshot; light/dark narrow screen; concurrent update and offline reload preserve model draft until successful reload; slow new conversation and SSE before HTTP receipt show one message and preserve next draft; next synthetic Responses task uses selected model',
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
