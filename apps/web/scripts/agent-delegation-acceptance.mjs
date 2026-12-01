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

  const verifyDetails = async () => {
    await page.getByRole('button', { name: '执行详情', exact: true }).click();
    const detail = page.getByRole('dialog', { name: '任务详情', exact: true });
    await expect(detail).toContainText('核对采摘记录');
    await expect(detail).toContainText('核对装箱记录');
    await expect(detail).toContainText(/回执-[a-f0-9]{12}/);
    const receipts = (await detail.innerText()).match(/回执-[a-f0-9]{12}/g);
    assert.equal(new Set(receipts).size, 2);
  };
  await verifyDetails();
  await page.reload();
  await verifyDetails();
} finally {
  await browser.close();
}
