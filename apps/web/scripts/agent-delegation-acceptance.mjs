import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const { DONTS_TEST_ORIGIN: origin, DONTS_TEST_CONVERSATION: conversation } = process.env;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(conversation && process.env.DONTS_TEST_PASSWORD);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 840 } });
  await page.goto(new URL('/login', origin).href);
  await page.getByLabel('用户名').fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).fill(process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(new URL('/agent?c=' + encodeURIComponent(conversation), origin).href);

  const verifyDetails = async () => {
    const receipts = new Set();
    for (const role of ['采摘调研', '装箱对照']) {
      await page.getByRole('button', { name: /^概览/ }).click({ timeout: 6000 });
      const overview = page.getByRole('dialog', { name: '概览' });
      await overview.getByRole('button', { name: new RegExp(role) }).click();
      const output = page.getByRole('region', { name: '子任务产出' });
      await expect(output).toContainText(/回执-[a-f0-9]{12}/);
      receipts.add((await output.innerText()).match(/回执-[a-f0-9]{12}/)[0]);
      await page.keyboard.press('Escape');
      await expect(output).toBeHidden();
    }
    assert.equal(receipts.size, 2);
    return receipts;
  };
  const first = await verifyDetails();
  await page.reload();
  assert.deepEqual(await verifyDetails(), first);
} finally {
  await browser.close();
}
