import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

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
    await page.getByRole('button', { name: '下一处修改' }).click();
    await expect(page.locator('[data-change]').nth(1)).toBeFocused();
    await page.getByRole('button', { name: '最终效果', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '修改后预览' })).toBeVisible();
    await expect(apply).toBeEnabled();
    const scroll = page.locator('.agent-preview-scroll');
    await scroll.evaluate(node => {
      node.scrollTop = 200;
    });
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(200);
    await page.getByRole('button', { name: '关闭预览', exact: true }).click();
    await page.getByRole('button', { name: '展开预览', exact: true }).click();
    await expect(apply).toBeEnabled();
    await expect(page.getByRole('button', { name: '最终效果', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(200);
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
