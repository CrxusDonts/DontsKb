import { expect, test } from '@playwright/test';

test('folding preserves the editor, text and selection while changing navigation', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 850 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mobile&writing&mode-controls');
  const editor = page.locator('.document-editor-content');
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('.editor-slot')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeVisible();
  await editor.click();
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' foldable draft');
  await expect(editor).toContainText('foldable draft');
  for (let index = 0; index < 5; index++) await page.keyboard.press('ArrowLeft');
  const selectionNode = await page.evaluateHandle(() => window.getSelection()?.anchorNode);
  const selectionOffset = await page.evaluate(() => window.getSelection()?.anchorOffset);
  const original = await editor.elementHandle();
  await page.setViewportSize({ width: 840, height: 850 });
  await expect(page.locator('[data-slot="mobile-nav"]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '页面', exact: true })).toBeVisible();
  await expect(editor).toContainText('foldable draft');
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  await expect(editor).toBeFocused();
  await expect.poll(() => selectionNode.evaluate(node => node === window.getSelection()?.anchorNode)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorOffset)).toBe(selectionOffset);
  await page.setViewportSize({ width: 412, height: 850 });
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeVisible();
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  await expect(editor).toContainText('foldable draft');
  await page.keyboard.type('@');
  await expect(editor).toContainText('foldable @draft');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('compact navigation opens search with reachable touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mobile');
  const navigation = page.getByRole('navigation', { name: '主导航', exact: true });
  await expect(navigation).toBeVisible();
  for (const button of await navigation.getByRole('link').or(navigation.getByRole('button')).all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const agentEnabled = await page.evaluate(async () => {
    const modulePath = '/src/app/capabilities.ts';
    return (await import(modulePath)).personalAgentEnabled();
  });
  await expect(navigation.getByRole('link')).toHaveText(
    agentEnabled ? ['知识库', '收集箱', 'Agent'] : ['知识库', '收集箱'],
  );
  await navigation.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
