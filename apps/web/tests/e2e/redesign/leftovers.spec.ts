import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

test('mobile body aligns with its title and tapped blocks expose floating actions', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  const title = page.getByRole('textbox', { name: '页面标题' });
  const paragraph = editor.locator('p').first();
  await expect
    .poll(async () => {
      const heading = await title.boundingBox();
      const body = await paragraph.boundingBox();
      return Math.abs(body!.x - heading!.x);
    })
    .toBeLessThanOrEqual(1);
  await paragraph.tap();
  const actions = page.getByRole('group', { name: '当前块操作' });
  await expect(actions.getByRole('button', { name: '添加块' })).toBeVisible();
  await expect(actions.getByRole('button', { name: '块操作', exact: true })).toBeVisible();
  const box = (await actions.boundingBox())!;
  const body = (await paragraph.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  expect(box.y + box.height).toBeLessThanOrEqual(body.y);
  await page.screenshot({ path: 'test-results/redesign/editor-mobile.png', animations: 'disabled' });
  await actions.getByRole('button', { name: '块操作', exact: true }).tap();
  await page.getByRole('menuitem', { name: '上移块', exact: true }).tap();
  await expect(editor.locator('p')).toHaveText(['First paragraph', 'Last paragraph']);
  await expect(page.getByRole('status').filter({ hasText: '此位置无法执行该操作' })).toBeVisible();
  await actions.getByRole('button', { name: '添加块' }).tap();
  await expect(editor.locator('p')).toHaveCount(3);
  await paragraph.tap();
  await actions.getByRole('button', { name: '块操作', exact: true }).tap();
  await expect(page.getByRole('menuitem', { name: '复制块', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(actions.getByRole('button', { name: '块操作', exact: true })).toBeFocused();
  await title.tap();
  await expect(actions).toHaveCount(0);
});
