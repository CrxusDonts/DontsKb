import { expect, test } from '@playwright/test';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('column selection toolbar paints above block handles and layout controls stay compact', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?columns');
  const text = page.locator('[data-blockid="review-left-text"]');
  await text.hover();
  const box = (await text.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height - 8, { steps: 12 });
  await page.mouse.up();
  const toolbar = page.locator('.selection-toolbar');
  await expect(toolbar).toBeVisible();
  expect(await toolbar.evaluate(el => Number(getComputedStyle(el).zIndex))).toBeGreaterThan(
    await page.locator('.block-drag-handle').evaluate(el => Number(getComputedStyle(el).zIndex)),
  );
  await toolbar.getByRole('button', { name: '加粗', exact: true }).click();
  await expect(text.locator('strong')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  const columns = page.locator('.columns-node');
  await columns.scrollIntoViewIfNeeded();
  const bounds = (await columns.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
  await expect(columns.getByRole('button', { name: '取消分栏' })).toBeVisible();
});
