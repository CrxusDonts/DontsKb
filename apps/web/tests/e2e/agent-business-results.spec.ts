import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory assistant fixtures');

for (const width of [375, 1280]) {
  test(`blog tasks show readable results and separate history at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html?purpose=blog_metadata&completed');
    await expect(page.getByRole('heading', { name: '发布信息建议' })).toBeVisible();
    await expect(page.getByText('介绍步骤、关联和执行结果的记录方式。')).toBeVisible();
    await expect(page.getByText('内部自动指令：只回复一个 JSON 对象，不要解释。')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: '功能任务操作' })).toContainText('文章的发布窗口');
    await expect(page.getByRole('button', { name: /原始请求与响应/ })).toHaveAttribute('aria-expanded', 'false');
    // The panel entrance translates it briefly; verify the settled layout rather than a transient animation frame.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: /原始请求与响应/ }).click();
    await expect(page.getByText('内部自动指令：只回复一个 JSON 对象，不要解释。')).toBeVisible();
    await page.getByRole('button', { name: '历史对话', exact: true }).click();
    await expect(page.getByText('还没有会话，开始一次新的对话吧。')).toBeVisible();
    await page.getByRole('button', { name: '功能任务', exact: true }).click();
    await expect(page.locator('.agent-history-open')).toContainText('博客发布信息 · Pi Telemetry');
    await page.locator('.agent-history-open').click();
    await expect(page.getByRole('heading', { name: '发布信息建议' })).toBeVisible();
  });
}

test('partial JSON and tool commentary do not become the visible business answer', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?purpose=blog_metadata');
  await expect(page.getByText('正在整理发布信息…')).toBeVisible();
  await page.evaluate(() => {
    window.agentFixture.command('append', '{"title":"半成品"');
    window.agentFixture.command('tool-round');
  });
  await expect(page.getByText('{"title":"半成品"', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '停止' }).click();
  await expect(page.getByText('任务已取消，现有内容已保留。')).toBeVisible();
  await expect(page.getByRole('heading', { name: '发布信息建议' })).toHaveCount(0);
  await page.getByRole('button', { name: '继续运行' }).click();
  await expect(page.getByText('已有后续运行，请查看最新结果。')).toBeVisible();
  await expect(page.getByRole('button', { name: '停止', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveCount(0);
});

test('normal chat keeps JSON and its input while capture material has readable fields', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?completed');
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeVisible();
  await expect(page.locator('.agent-markdown').last()).toContainText('"title":');
  await expect(page.getByRole('heading', { name: '发布信息建议' })).toHaveCount(0);
  await page.goto('/tests/e2e/fixtures/agent-chat.html?purpose=capture_enrichment&completed');
  await page.getByText('任务计划与材料', { exact: true }).click();
  await page.getByRole('button', { name: /收集整理结果/ }).click();
  await expect(page.getByText('真实材料的摘要。')).toBeVisible();
  await expect(page.getByText('核对来源再采用')).toBeVisible();
  await expect(page.getByRole('link', { name: '打开收集箱' })).toBeVisible();
});
