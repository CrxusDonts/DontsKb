import { enterEditMode } from './support/edit-mode';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory router fixture.');

for (const width of [1600, 390]) {
  test(`both reference directions group pages and locate original paragraphs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?references');
    const summary = page.getByRole('navigation', { name: '页面引用关系' });
    await expect(summary.getByRole('button', { name: '1 个引用', exact: true })).toBeVisible();
    await expect(summary.getByRole('button', { name: '1 个反向链接' })).toBeVisible();
    await summary.getByRole('button', { name: '1 个引用', exact: true }).click();
    const details = page.getByRole(width < 720 ? 'dialog' : 'complementary', { name: '页面详情' });
    await expect(details.getByRole('tab')).toHaveCount(5);
    await expect(details.getByRole('tab', { name: '引用', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(details.getByText('普通链接的引用上下文')).toBeVisible();
    await expect(details.getByRole('button', { name: '工具协议', exact: true })).toHaveCount(1);
    await details.getByRole('tab', { name: '反向链接' }).click();
    await expect(details.getByRole('button', { name: '设计笔记', exact: true })).toHaveCount(1);
    await details.getByRole('button', { name: '展开 2 处引用' }).click();
    await expect(details.getByText('同一页面还有第二处引用。')).toBeVisible();
    await details.getByRole('tab', { name: '引用', exact: true }).click();
    await details.getByRole('button', { name: '展开 2 处引用' }).click();
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true, includeHidden: true });
    await editor.evaluate(element => {
      element.dataset.referencesIdentity = 'original';
    });
    await details.getByRole('button', { name: '定位引用 2' }).click();
    await expect(editor.locator('[data-blockid="second-reference"]')).toBeInViewport();
    await expect(editor).toHaveAttribute('data-references-identity', 'original');
    if (width < 720) await expect(details).not.toBeVisible();
    await summary.getByRole('button', { name: '1 个引用', exact: true }).click();
    await expect.poll(() => details.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await details.getByRole('button', { name: '工具协议', exact: true }).click();
    if (width === 1600) {
      await expect(details.getByRole('tabpanel', { name: '引用' })).toHaveText('正在加载引用…');
    }
    await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('工具协议');
    await summary.getByRole('button', { name: '1 个反向链接' }).click();
    await expect(details.getByRole('button', { name: '知识架构', exact: true })).toHaveCount(1);
    await details.getByRole('button', { name: '展开 2 处引用' }).click();
    await details.getByRole('button', { name: '定位引用 2' }).click();
    await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('知识架构');
    await expect(editor.locator('[data-blockid="second-reference"]')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('outgoing count follows native editing and undo without waiting for a save', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?references');
  const summary = page.getByRole('navigation', { name: '页面引用关系' });
  await enterEditMode(page);
  await summary.getByRole('button', { name: '1 个引用', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true, includeHidden: true });
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await editor.press('ControlOrMeta+a');
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('没有引用的草稿');
  await expect(summary.getByRole('button', { name: /个引用$/ })).toHaveCount(0);
  await expect(page.getByText('此页还没有引用其他页面。')).toBeVisible();
  await editor.press('ControlOrMeta+z');
  await expect(summary.getByRole('button', { name: '1 个引用', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '展开 2 处引用' })).toBeVisible();
});
