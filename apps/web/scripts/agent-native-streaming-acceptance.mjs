import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

// 仅隔离的 test_agent.py 会提供合成账号凭据；不录 trace/HAR、不拦截响应，也不把令牌放进 URL。
const origin = process.env.DONTS_TEST_ORIGIN;
const conversation = process.env.DONTS_TEST_CONVERSATION;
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

  // Leave the original gated request intact. Stop a separate answer after its first visible text.
  await page.setViewportSize({ width: 1280, height: 860 });
  const newChat = page
    .getByRole('navigation', { name: 'Agent 会话' })
    .getByRole('button', { name: '新对话', exact: true })
    .first();
  await newChat.click();
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  await input.fill('SLOW 展示一个可以中途停止的回答。');
  await input.press('Enter');
  const transcript = page.getByRole('log', { name: 'Agent 对话' });
  await expect(transcript).toContainText('等待中的合约片段。', { timeout: 10000 });
  const stop = page.getByRole('button', { name: '停止', exact: true });
  await stop.click();
  const retained = '已停止 · 已保留生成的回答';
  await expect(transcript).toContainText(retained, { timeout: 10000 });
  await page.reload();
  await expect(transcript).toContainText(retained);
  await expect(transcript).toContainText('等待中的合约片段。');
  await page.getByRole('button', { name: /^执行轨迹/ }).click();
  await expect(page.getByText('contract-only', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(evidence, 'screenshots', 'stopped-partial.png'), animations: 'disabled' });

  // The provider sends only a reasoning summary and tool arguments before the gate opens.
  await newChat.click();
  await input.fill('NATIVE_STREAM_PROGRESS: 请查找材料。');
  await input.press('Enter');
  await expect(page.getByText('正在准备：搜索知识库', { exact: true })).toBeVisible();
  await stop.click();
  const empty = '已停止 · 尚未生成回答';
  await expect(transcript).toContainText(empty, { timeout: 10000 });
  await page.reload();
  await expect(transcript).toContainText(empty);
  await expect(transcript).not.toContainText('待处理');
  await page.screenshot({ path: join(evidence, 'screenshots', 'stopped-empty.png'), animations: 'disabled' });
} finally {
  await browser.close();
}
