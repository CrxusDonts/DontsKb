import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const width of [1280, 390])
  test(`shows task progress from the public AgentSnapshot protocol at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-task.html');
    await expect(page.getByRole('button', { name: /任务计划/ })).toBeVisible();
    await expect(page.getByRole('region', { name: /任务计划/ })).toBeHidden();
    await page.getByRole('button', { name: /任务计划/ }).click();
    await expect(page.getByRole('region', { name: /任务计划/ })).toContainText('比较结论与冲突');
    await expect(page.getByText('已保存 1 份任务材料', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

test('keeps the task card and composer readable in a narrow expanded panel', async ({ page }) => {
  await page.setViewportSize({ width: 912, height: 1200 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel&task');
  await page.getByRole('button', { name: '展开宽阅读模式' }).click();
  await page.getByText('任务计划与材料', { exact: true }).click();

  const panel = page.locator('.agent-panel:not(.agent-panel-closing)');
  const thread = panel.locator('.agent-thread');
  const taskCard = page.locator('.agent-task-progress');
  const composer = panel.locator('.agent-composer');
  await expect(taskCard).toBeVisible();
  await expect(page.getByRole('region', { name: /任务计划/ })).toBeHidden();

  const [panelBox, threadBox, taskBox, composerBox] = await Promise.all([
    panel.boundingBox(),
    thread.boundingBox(),
    taskCard.boundingBox(),
    composer.boundingBox(),
  ]);
  expect(threadBox!.width).toBeGreaterThan(700);
  expect(taskBox!.width).toBeGreaterThan(700);
  expect(composerBox!.x + composerBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`reviews changes and preserves reading position at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/tests/e2e/fixtures/agent-preview.html');
    await page.getByRole('button', { name: '展开预览', exact: true }).click();
    const apply = page.getByRole('button', { name: '确认修改《自动保存与版本管理》' });
    await expect(apply).toBeEnabled();
    await expect(page.getByLabel('状态变化')).toHaveText('false,true');
    await expect(page.getByRole('button', { name: '修改对比', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const box = await apply.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
    await page.screenshot({ path: testInfo.outputPath('review.png') });
    const nextChange = page.getByRole('button', { name: '下一处修改' });
    for (let index = 0; index < 5; index++) await nextChange.click();
    const activeChange = page.locator('[data-change]').nth(5);
    await expect(activeChange).toBeFocused();
    await expect
      .poll(async () => {
        const [navigationBox, changeBox] = await Promise.all([
          page.locator('.agent-change-navigation').boundingBox(),
          activeChange.boundingBox(),
        ]);
        return changeBox!.y - navigationBox!.y - navigationBox!.height;
      })
      .toBeGreaterThanOrEqual(8);
    await page.getByRole('button', { name: '最终效果', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '修改后预览' })).toBeVisible();
    await expect(apply).toBeEnabled();
    const scroll = page.locator('.agent-preview-scroll');
    const scrollTarget = await scroll.evaluate(node => Math.min(200, node.scrollHeight - node.clientHeight));
    await scroll.evaluate((node, target) => {
      node.scrollTop = target;
    }, scrollTarget);
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(scrollTarget);
    await page.getByRole('button', { name: '关闭预览', exact: true }).click();
    await page.getByRole('button', { name: '展开预览', exact: true }).click();
    await expect(apply).toBeEnabled();
    await expect(page.getByRole('button', { name: '最终效果', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(scrollTarget);
    if (viewport.width < 768) {
      await page.getByRole('button', { name: '对话', exact: true }).click();
      await expect(page.getByText('对话保留在这里，可继续提出修改要求。')).toBeVisible();
      await page.getByRole('button', { name: '修改预览', exact: true }).click();
    }
    await apply.click();
    await expect(page.getByRole('status')).toHaveText('修改已应用，可以继续阅读文章。');
    await expect(page.getByRole('button', { name: '查看文章', exact: true })).toBeVisible();
  });
}

for (const width of [1280, 390]) {
  test(`continues refining without applying and compares with the previous proposal at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-preview.html?refinement');
    await page.getByRole('button', { name: '展开预览', exact: true }).click();
    await expect(page.getByRole('button', { name: '确认修改《自动保存与版本管理》' })).toBeEnabled();
    await page.getByText('与上一版提案对比', { exact: true }).click();
    await expect(page.locator('.agent-previous-proposal')).toHaveAttribute('open', '');
    await page.getByRole('button', { name: '继续调整', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '继续调整上一版' })).toBeFocused();
    await expect(page.getByText('修改已应用，可以继续阅读文章。')).toHaveCount(0);
  });
  test(`checks and navigates a block citation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-citation.html');
    await page.getByText('自动保存设计 · 区块引用', { exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('文章已更新，以下片段来自回答时的版本。');
    await expect(page.getByText('本地草稿先持久化，再提交服务器。')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('citation.png') });
    await page.getByRole('link', { name: '定位原文区块' }).click();
    await expect(page.getByText('定位区块：保存 顺序')).toBeVisible();
  });
}

for (const width of [1280, 390])
  test(`returns to the real composer from a proposal at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
    await page.getByRole('button', { name: '查看修改', exact: true }).click();
    const review = page.getByRole('region', { name: '修改预览', exact: true });
    await review.getByRole('button', { name: '继续调整', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeFocused();
    await expect(page.getByText('继续调整：精简标题', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: '给助手的问题' }).fill('再精简一点');
    await page.getByRole('button', { name: '取消继续调整' }).click();
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveValue('再精简一点');
  });

test('shows a local pending turn before a slow message request is accepted and preserves later input', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel&send-delay');
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('需要立即看到的请求');
  const send = page.getByRole('button', { name: '发送', exact: true });
  await send.click();

  const pending = page.locator('.agent-send-feedback');
  await expect(pending).toContainText('需要立即看到的请求', { timeout: 250 });
  await expect(pending).toContainText('正在发送请求', { timeout: 250 });
  await expect(page.getByRole('button', { name: '提交中…', exact: true })).toBeDisabled();
  await page
    .getByRole('button', { name: '提交中…', exact: true })
    .evaluate(button => (button as HTMLButtonElement).click());
  await expect.poll(() => page.locator('html').getAttribute('data-message-posts')).toBe('1');

  await input.fill('网络等待期间写下的下一条');
  await expect(page.getByText('需要立即看到的请求', { exact: true })).toBeVisible();
  await expect(pending).toHaveCount(0, { timeout: 2500 });
  await expect(page.getByText('需要立即看到的请求', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('网络等待期间写下的下一条');
});

for (const width of [1280, 390])
  test(`opens and closes the assistant with focus return at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-citation.html?panel&motion');
    const opener = page.getByRole('button', { name: '打开助手', exact: true });
    await opener.focus();
    await opener.click();
    const panel = page.getByRole(width < 768 ? 'dialog' : 'complementary', { name: '助手', exact: true });
    await expect(panel).toBeVisible();
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeFocused();
    await panel.getByRole('button', { name: '关闭助手', exact: true }).click();
    const closingPanel = page.locator('.agent-panel.agent-panel-closing');
    await expect(closingPanel).toBeAttached();
    await expect(opener).toBeFocused();
    await expect(closingPanel).toHaveCount(0, { timeout: 500 });
  });
