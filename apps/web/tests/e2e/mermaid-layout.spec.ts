import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory editor fixture.');

test('renders multiple diagrams, edits source, preserves undo and recovers from invalid syntax', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid');
  const flow = page.locator('[data-blockid="diagram-flow"]');
  const sequence = page.locator('[data-blockid="diagram-sequence"]');
  for (const block of [flow, sequence]) {
    const image = block.getByRole('img', { name: 'Mermaid 图表' });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  await flow.getByRole('button', { name: '查看源码' }).click();
  const code = flow.locator('pre code');
  await expect(code).toBeVisible();
  await page.keyboard.down('Shift');
  for (let index = 0; index < 'flowchart TB'.length; index++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.insertText('flowchart LR');
  await flow.getByRole('button', { name: '查看图表' }).click();
  await expect(flow.getByRole('img')).toBeVisible();
  await flow.getByRole('button', { name: '查看源码' }).click();
  await expect(code).toContainText('flowchart LR');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toContainText('flowchart TB');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(code).toContainText('flowchart LR');
  const broken = page.locator('[data-blockid="diagram-invalid"]');
  await expect(broken.getByRole('alert')).toContainText('无法渲染');
  await broken.getByRole('button', { name: '查看源码' }).click();
  await page.keyboard.down('Shift');
  for (let index = 0; index < 'flowchart LR\n A[broken'.length; index++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  await page.keyboard.insertText('flowchart LR; C[修正] --> D[完成]');
  await broken.getByRole('button', { name: '查看图表' }).click();
  await expect(broken.getByRole('img')).toBeVisible();
  await expect(broken.getByRole('alert')).toHaveCount(0);
  await broken.getByRole('button', { name: '查看源码' }).click();
  await page.keyboard.press('ControlOrMeta+Enter');
  await page.keyboard.type('Exit code');
  await expect(
    page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('p').filter({ hasText: 'Exit code' }),
  ).toBeVisible();
});

test('read-only diagrams fit a narrow viewport and source remains available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid&readonly');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  const flow = page.locator('[data-blockid="diagram-flow"]');
  await expect(flow.getByRole('img')).toBeVisible();
  await expect
    .poll(() => flow.getByRole('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  expect(await flow.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(flow.getByRole('combobox')).toHaveCount(0);
  await flow.getByRole('button', { name: '查看源码' }).click();
  await expect(flow.locator('pre code')).toContainText('flowchart TB');
  await expect(editor).toHaveAttribute('contenteditable', 'false');
});
