import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { expectBearerWithoutCookie } from '../tests/e2e/support/credential-safe-assertions.ts';

const expect = playwrightExpect.configure({ timeout: 30000 });
const origin = process.env.DONTS_TEST_ORIGIN,
  evidence = process.env.DONTS_TEST_EVIDENCE,
  conversation = process.env.DONTS_TEST_CODE_CONVERSATION;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(evidence && conversation);
const shots = join(evidence, 'screenshots');
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(e.name + ': ' + e.message));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/agent/') || url.pathname.startsWith('/api/v1/assets/')) {
    expectBearerWithoutCookie(request.headers());
    assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
  }
});
const checks = [];
async function snap(name) {
  await page.screenshot({ path: join(shots, name + '.png'), fullPage: true });
}
try {
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名', { exact: true }).fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname != '/login');
  await page.goto(origin + '/agent?c=' + conversation);

  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  if (!(await input.isVisible().catch(() => false))) {
    const item = page.locator('a[href*="' + conversation + '"]').first();
    if (await item.isVisible().catch(() => false)) await item.click();
  }
  await expect(input).toBeVisible();
  await expect(page.getByRole('switch', { name: '代码沙箱' })).toHaveCount(0);

  await page.getByRole('button', { name: '添加附件' }).click();
  await expect(page.getByRole('menuitem', { name: /使用技能/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '选择技能' })).toHaveCount(0);
  const previousDraft = await input.inputValue();
  await input.fill('/');
  await expect(page.getByRole('listbox', { name: '快捷选择技能' })).toBeVisible();
  await snap('skills-picker');
  await page.keyboard.press('Escape');
  await input.fill(previousDraft);
  checks.push('composer exposes Agent Skills through the inline slash picker');

  for (const dark of [false, true]) {
    await page.evaluate(dark => {
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    }, dark);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(input).toBeVisible();
    await expect
      .poll(async () => {
        const box = await input.boundingBox();
        return !!box && box.y >= 0 && box.y + box.height <= 844;
      })
      .toBe(true);
    await snap('agent-narrow-' + (dark ? 'dark' : 'light'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  checks.push('real browser narrow light/dark; composer remains in viewport; no horizontal overflow');

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + '/settings?section=agent&returnTo=/agent');
  await expect(page.getByRole('region', { name: '技能' })).toBeVisible();
  await expect(page.getByText('knowledge-synthesis', { exact: true })).toBeVisible();
  await snap('agent-skills-settings');
  checks.push('agent settings displays built-in and custom Agent Skills sections');

  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'sandbox-browser-report.json'),
    JSON.stringify(
      { checks, pageErrors: errors, screenshots: shots, physicalImeVerified: false, realDeviceVerified: false },
      null,
      2,
    ),
  );
} finally {
  await context.close();
  await browser.close();
}
