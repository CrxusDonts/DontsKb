import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('wraps and collapses code without losing text, and preserves native editing and undo', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
  const block = page.getByRole('group', { name: '代码块', exact: true });
  const source = block.locator('pre code');
  const original = await source.textContent();
  await page.getByRole('button', { name: '自动换行', exact: true }).click();
  await expect(source).toHaveCSS('white-space', 'pre-wrap');
  await page.getByRole('button', { name: '收起代码', exact: true }).click();
  await expect(source).toBeHidden();
  await expect(block.locator('pre code')).toHaveText(original!);
  await page.getByRole('button', { name: '展开代码', exact: true }).click();
  await expect(source).toBeVisible();
  await page.keyboard.type('EDIT');
  await expect(source).toContainText('EDIT');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(source).toHaveText(original!);
  await page.setViewportSize({ width: 375, height: 812 });
  await block.scrollIntoViewIfNeeded();
  const bounds = await block.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  await expect(block.getByRole('button', { name: '复制代码' })).toBeVisible();
});
