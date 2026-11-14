import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

// 仅隔离的 test_agent.py 会提供合成账号凭据；不录 trace/HAR、不拦截响应，也不把令牌放进 URL。
const origin = process.env.DONTS_TEST_ORIGIN;
const conversation = process.env.DONTS_TEST_STREAM_CONVERSATION;
const evidence = process.env.DONTS_TEST_EVIDENCE;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(conversation && evidence && process.env.DONTS_TEST_PASSWORD);
await mkdir(join(evidence, 'screenshots'), { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名').fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).fill(process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(origin + '/agent?c=' + encodeURIComponent(conversation));
  for (const [theme, width, height] of [
    ['light', 1440, 1000],
    ['dark', 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await expect(page.getByText('正在准备：搜索知识库', { exact: true })).toBeVisible();
    await expect(page.getByTestId('agent-activity-indicator')).toBeVisible();
    await expect(page.getByText('等待模型响应…')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({
      path: join(evidence, 'screenshots', `native-stream-${theme}.png`),
      animations: 'disabled',
    });
  }
} finally {
  await browser.close();
}
