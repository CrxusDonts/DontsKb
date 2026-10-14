import { expect, test } from '@playwright/test';

test('folding preserves the editor, text and selection while changing navigation', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 850 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mobile&writing&mode-controls');
  const editor = page.locator('.document-editor-content');
  await expect(editor).toBeVisible();
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' foldable draft');
  for (let index = 0; index < 5; index++) await page.keyboard.press('ArrowLeft');
  const selectionNode = await page.evaluateHandle(() => window.getSelection()?.anchorNode);
  const selectionOffset = await page.evaluate(() => window.getSelection()?.anchorOffset);
  const original = await editor.elementHandle();
  await page.setViewportSize({ width: 840, height: 850 });
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '页面列表' })).toBeVisible();
  await expect(editor).toContainText('foldable draft');
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  expect(await editor.evaluate(node => node === document.activeElement)).toBe(true);
  expect(await selectionNode.evaluate(node => node === window.getSelection()?.anchorNode)).toBe(true);
  expect(await page.evaluate(() => window.getSelection()?.anchorOffset)).toBe(selectionOffset);
  await page.setViewportSize({ width: 412, height: 850 });
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  await expect(editor).toContainText('foldable draft');
  await page.keyboard.type('@');
  await expect(editor).toContainText('foldable @draft');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('compact navigation opens search with reachable touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mobile');
  const navigation = page.getByRole('navigation', { name: '手机导航' });
  await expect(navigation).toBeVisible();
  for (const button of await navigation.getByRole('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  await expect(navigation.getByRole('button')).toHaveText(['收集箱', 'Agent', '知识库']);
  await page.getByRole('button', { name: '搜索页面', exact: true }).last().click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
