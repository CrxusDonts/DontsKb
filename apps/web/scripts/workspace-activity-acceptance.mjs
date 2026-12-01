import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { submitTestLogin } from '../tests/e2e/support/auth.ts';

const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
const { webOrigin, username, password, activity, evidenceDirectory } = config;
const address = new URL(webOrigin);
assert.equal(address.hostname, '127.0.0.1');
assert.equal(address.protocol, 'http:');
const expect = playwrightExpect.configure({ timeout: 15_000 });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Shanghai' });
  await page.goto(webOrigin + '/login');
  await submitTestLogin(page, username, password);
  await page.waitForURL(url => url.pathname !== '/login');

  function summaryResponse(range) {
    return page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/v1/workspace/activity' && url.searchParams.get('range') === range;
    });
  }

  const [initial] = await Promise.all([summaryResponse('30d'), page.goto(webOrigin)]);
  const panel = page.getByRole('region', { name: '工作区活动' });
  async function verify(response, count) {
    assert.equal(response.status(), 200);
    const { data } = await response.json();
    assert.equal(data.editedPages, count);
    assert.equal(data.newCaptures, 1);
    assert.equal(data.activeConversations, 1);
    assert.ok(data.modelRequests >= 1);
    assert.ok(data.topModel);
    await expect(panel.getByText(data.topModel, { exact: false })).toBeVisible();
  }
  await verify(initial, 2);
  await expect(page.getByRole('region', { name: '继续写作' }).getByText('今日写作验收')).toBeVisible();
  await page.screenshot({ path: join(evidenceDirectory, 'web-desktop.png') });
  for (const [range, label, count] of [
    ['7d', '7 天', 1],
    ['all', '全部', 3],
  ]) {
    const response = summaryResponse(range);
    await panel.getByRole('button', { name: label, exact: true }).click();
    await verify(await response, count);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole('button', { name: '30 天', exact: true }).click();
  await expect(panel.getByText('写作与收集', { exact: true }).first()).toBeInViewport();
  await expect(panel.getByText('Agent 用量', { exact: true })).toBeInViewport();
  await page.screenshot({ path: join(evidenceDirectory, 'web-mobile.png') });
  for (const href of [
    '/documents/' + activity.documentId,
    '/captures/' + activity.captureId,
    '/agent?c=' + activity.conversationId,
  ]) {
    await panel.getByRole('button', { name: '查看当天' }).click();
    const dialog = page.getByRole('dialog');
    const item = dialog.locator('a[href="' + href + '"]');
    await expect(item).toBeVisible();
    await item.click();
    await page.waitForURL(url => url.pathname + url.search === href);
    await page.goto(webOrigin);
  }
  console.log('Chromium verified all three ranges and opened the document, capture and Agent conversation.');
} finally {
  await browser.close();
}
