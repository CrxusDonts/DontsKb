import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

// 仅由隔离验收启动，不拦截API、不录制trace/HAR，也不使用真实供应商Key。
const {
  DONTS_TEST_ORIGIN: origin,
  DONTS_TEST_USERNAME: username,
  DONTS_TEST_PASSWORD: password,
  DONTS_TEST_EVIDENCE: evidence,
} = process.env;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(username && password && evidence);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.name));
const screenshots = join(evidence, 'screenshots');
await mkdir(screenshots, { recursive: true });
try {
  await page.goto(origin + '/login?redirect=%2Fsettings%3Fsection%3Dconnections');
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(origin + '/settings?section=connections');
  const tavily = page.getByRole('group', { name: 'Tavily 网页搜索' });
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toBeVisible();
  await expect(tavily.getByRole('switch')).not.toBeChecked();
  await tavily.getByLabel('Tavily API Key', { exact: true }).fill('synthetic-browser-service-key');
  const saved = page.waitForResponse(
    response => response.url().endsWith('/agent/service-settings/tavily') && response.request().method() === 'PUT',
  );
  await tavily.getByRole('button', { name: '保存 Tavily' }).click();
  assert.equal((await saved).status(), 200);
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toHaveValue('');
  await expect(tavily.getByText('已保存配置，未测试服务连通性。')).toBeVisible();
  await page.reload();
  await expect(tavily.getByRole('button', { name: '清除 Tavily Key' })).toBeEnabled();
  await expect(tavily.getByLabel('Tavily API Key', { exact: true })).toHaveValue('');
  await tavily.getByRole('button', { name: '清除 Tavily Key' }).click();
  await tavily.getByRole('button', { name: '保存 Tavily' }).click();
  await expect(tavily.getByText('未配置 Key，默认关闭。')).toBeVisible();
  const e2b = page.getByRole('group', { name: 'E2B 代码沙箱' });
  await expect(e2b.getByLabel('E2B 模板 ID', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(screenshots, 'tool-service-real-light.png'), fullPage: true });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.screenshot({ path: join(screenshots, 'tool-service-real-dark.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(screenshots, 'tool-service-real-narrow.png'), fullPage: true });
  assert.ok(
    !(await page.evaluate(() => JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)]))).includes(
      'synthetic-browser-service-key',
    ),
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'tool-service-browser-report.json'),
    JSON.stringify(
      {
        realHttp: true,
        realDatabase: true,
        realProvider: false,
        checks: [
          'save without revealing key',
          'reload preserves configured state',
          'explicit clear',
          'light/dark/narrow',
        ],
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} finally {
  await context.close();
  await browser.close();
}
