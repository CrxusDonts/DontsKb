import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const { DONTS_TEST_ORIGIN: origin, DONTS_TEST_CONVERSATION: conversation } = process.env;
assert.equal(new URL(origin).hostname, '127.0.0.1');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(new URL('/login', origin).href);
  await page.getByLabel('用户名').fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).fill(process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(new URL('/agent?c=' + encodeURIComponent(conversation), origin).href);
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('整理一份简短的工作笔记。');
  await input.press('Enter');
  const banner = page.locator('[data-slot="task-banner"]');
  const result = banner
    .locator(':scope > div')
    .first()
    .getByText('模型未能完整返回，本次处理已暂停。', { exact: true });
  await expect(result).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(result).toBeVisible();
  await banner.getByRole('button', { name: '继续任务' }).click();
  await expect(page.getByLabel('Agent 回答')).toHaveText('工作笔记已整理完毕。', { timeout: 30_000 });
} finally {
  await browser.close();
}
