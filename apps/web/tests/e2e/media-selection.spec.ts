import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('image selection hugs media and resizing can be cancelled', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/rich-media.html');
  const image = page.getByRole('button', { name: '选中图片：示例图片', exact: true });
  await image.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.node-assetImage')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.node-assetImage')).toHaveCSS('outline-style', 'none');
  await expect(page.getByRole('button', { name: '查看原图', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '图片设置', exact: true }).click();
  await page.getByRole('button', { name: '50%', exact: true }).click();
  await expect(page.locator('.node-assetImage')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape');
  const handle = page.getByRole('button', { name: '拖动图片右边调整宽度', exact: true });
  const before = await page.getByLabel('文档数据').textContent();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y + 30);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByLabel('文档数据')).toHaveText(before!);
  await page.getByRole('button', { name: '查看原图', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('diagram resize persists and undo restores its width', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/rich-media.html?diagram');
  const diagram = page.locator('[data-blockid="diagram-fixture"]');
  await diagram.getByRole('button', { name: '选中图片：示例图表', exact: true }).click();
  const before = await page.getByLabel('文档数据').textContent();
  const handle = diagram.getByRole('button', { name: '拖动图表右边调整宽度', exact: true });
  await expect(handle).toHaveCSS('position', 'absolute');
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const frameBox = (await diagram.locator('.image-presentation-frame').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(frameBox.x);
  expect(box.x + box.width).toBeLessThanOrEqual(frameBox.x + frameBox.width + 1);
  expect(Math.abs(box.x + box.width - (frameBox.x + frameBox.width))).toBeLessThanOrEqual(2);
  expect(
    await handle.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element;
    }),
  ).toBe(true);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 140, box.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect(diagram.locator('.image-presentation-frame')).not.toHaveAttribute('style', 'width: 100%;');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  expect(
    JSON.parse((await page.getByLabel('文档数据').textContent())!).content.find(
      (node: { type: string }) => node.type === 'diagram',
    ),
  ).toEqual(JSON.parse(before!).content.find((node: { type: string }) => node.type === 'diagram'));
});
