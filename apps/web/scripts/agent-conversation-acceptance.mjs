import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const { DONTS_TEST_ORIGIN: origin, DONTS_TEST_CONVERSATION: conversation } = process.env;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(conversation && process.env.DONTS_TEST_PASSWORD);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(new URL('/login', origin).href);
  await page.getByLabel('用户名').fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).fill(process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(new URL('/agent?c=' + encodeURIComponent(conversation), origin).href);

  const answers = page.locator('[data-message-kind="answer"]');
  await expect(answers).toHaveCount(2);
  await expect(page.locator('[data-message-kind="status_reply"]')).toHaveCount(1);
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).fill('换句话说，这代表什么？');
  const accepted = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/agent/conversations/' + conversation + '/messages',
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const { data } = await (await accepted).json();
  assert.equal(data.resolution, 'replied');
  assert.ok(data.task == null);
  await expect(answers).toHaveCount(3);
  await page.reload();
  await expect(answers).toHaveCount(3);
  await expect(answers.last()).toContainText('代表状态已确认。');
} finally {
  await browser.close();
}
