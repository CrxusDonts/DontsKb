import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory assistant fixtures');
for (const width of [1280, 390]) {
  test(`real execution stages and folded engineering details at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-activity.html');
    await page.getByRole('button', { name: /查看过程/ }).click();
    const stages = page.getByRole('list', { name: '本轮执行阶段' });
    await expect(stages.locator('li')).toHaveCount(3);
    await expect(stages).toContainText('读取文章 · 已完成');
    await expect(stages).toContainText('搜索知识库 · 失败');
    await expect(stages).toContainText('搜索知识库 · 已完成');
    await expect(stages).not.toContainText('目录');
    await page.screenshot({ path: testInfo.outputPath('execution-stages.png') });
    await page.getByText('高级执行详情', { exact: true }).click();
    await page.getByText('搜索知识库 · 失败', { exact: true }).last().click();
    await expect(page.getByText('private-document-id', { exact: true })).toBeHidden();
    const step = page.locator('.agent-execution-details li').filter({ hasText: '搜索知识库 · 失败' });
    await step.getByText('技术详情', { exact: true }).click();
    await expect(page.getByText('private-document-id', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('execution-technical-expanded.png') });
    await page.getByRole('button', { name: '继续运行' }).click();
    await expect(page.getByRole('textbox', { name: '补充要求' })).toHaveValue('尚未发送的补充要求');
    await expect(page.getByText('已请求继续运行')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  test(`preview emphasis preserves scroll and responds to a repeated view intent at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-preview.html');
    await page.getByRole('button', { name: '展开预览' }).click();
    await expect(page.getByRole('region', { name: '确认后的变化' })).toContainText('媒体变化');
    await expect(page.getByText('提案 ID：preview', { exact: true })).toBeHidden();
    await expect(page.locator('.agent-change-flash')).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath('review-summary-and-change-flash.png') });
    const scroll = page.locator('.agent-preview-scroll');
    await scroll.evaluate(node => {
      node.scrollTop = 120;
    });
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(120);
    await expect(page.locator('.agent-change-flash')).toHaveCount(0);
    await page.getByRole('button', { name: '关闭预览' }).click();
    await page.getByRole('button', { name: '展开预览' }).click();
    await expect(page.locator('.agent-change-flash')).toHaveCount(1);
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(120);
    await expect(page.locator('.agent-change-flash')).toHaveCount(0);
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(120);
    await page.locator('.agent-proposal-summary > details > summary').click();
    await page.screenshot({ path: testInfo.outputPath('proposal-technical-expanded.png') });
  });
}

for (const stale of [false, true])
  test(`applied proposal routes only an authoritative retained block (stale=${stale})`, async ({ page }) => {
    await page.goto(`/tests/e2e/fixtures/agent-citation.html?panel&applied-target${stale ? '&stale-version' : ''}`);
    await page.getByRole('button', { name: '查看文章', exact: true }).click();
    await expect(page).toHaveURL(stale ? /\/documents\/document(?:\?|$)/ : /block=one/);
    if (!stale) await expect(page.locator('[data-blockid="one"]')).toHaveClass(/block-target-flash/);
    else await expect(page.locator('.block-target-flash')).toHaveCount(0);
  });

test('repeated view intent keeps verified approval ready and preserves split-chat input', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  const approval = page.getByRole('button', { name: '确认修改《建议标题》' });
  await expect(approval).toBeEnabled();
  await expect(page.locator('.agent-change-flash')).toHaveCount(1);
  await expect(page.locator('.agent-change-flash')).toHaveCount(0);
  await page.getByRole('button', { name: '展开对话', exact: true }).click();
  await page.getByRole('textbox', { name: '给助手的问题' }).fill('保留我的补充');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  await expect(approval).toBeEnabled();
  await expect(page.locator('.agent-change-flash')).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveValue('保留我的补充');
});

test('postponing review preserves its proposal and model popup remains usable in split review', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  await page.getByRole('button', { name: '展开对话', exact: true }).click();
  await page.getByRole('combobox', { name: '选择助手模型' }).click();
  const option = page.getByRole('option').first();
  await expect(option).toBeVisible();
  expect(await option.evaluate(node => !!node.closest('[inert]'))).toBe(false);
  await option.click();
  await page.getByRole('button', { name: '暂不应用', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看修改', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认修改《建议标题》' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '拒绝建议', exact: true })).toBeVisible();
});
