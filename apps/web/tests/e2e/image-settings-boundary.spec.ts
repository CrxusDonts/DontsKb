import { expect, test } from '@playwright/test';
import { openDetails } from './support/shell';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const width of [1280, 1920]) {
  test(`image settings remain inside the paper with the shared right panel open at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?fidelity');
    await openDetails(page);
    const image = page.locator('[data-blockid="image"]');
    const trigger = image.getByRole('button', { name: '图片设置', exact: true });
    await image.hover();
    await trigger.click();
    const panel = page.getByRole('dialog', { name: '图片尺寸与对齐' });
    await expect(panel).toBeVisible();
    await expect
      .poll(async () => {
        const bounds = (await panel.boundingBox())!;
        const main = (await page.locator('.workspace-main').boundingBox())!;
        return (
          bounds.x >= main.x &&
          bounds.x + bounds.width <= main.x + main.width &&
          bounds.y >= 0 &&
          bounds.y + bounds.height <= 900
        );
      })
      .toBe(true);
    await panel.getByRole('button', { name: '75%', exact: true }).click();
    await expect(image.locator('.image-presentation-frame')).toHaveCSS('width', /px$/);
    await expect(image.locator('.image-presentation-frame')).toHaveAttribute('style', 'width: 75%;');
    await panel.getByRole('radio', { name: '右对齐', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await panel.getByRole('spinbutton', { name: '图片宽度百分比' }).focus();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test('image settings fit narrow screens and flip above a low trigger', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?fidelity');
  const image = page.locator('[data-blockid="image"]');
  await image.hover();
  await image.getByRole('button', { name: '图片设置', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '图片尺寸与对齐' });
  await expect
    .poll(async () => {
      const bounds = (await panel.boundingBox())!;
      return bounds.x >= 0 && bounds.x + bounds.width <= 375 && bounds.y >= 0 && bounds.y + bounds.height <= 700;
    })
    .toBe(true);
  const trigger = image.getByRole('button', { name: '图片设置', exact: true });
  await trigger.evaluate(element =>
    element.closest('main')!.scrollBy(0, element.getBoundingClientRect().bottom - innerHeight + 24),
  );
  await expect
    .poll(async () => {
      const bounds = (await panel.boundingBox())!;
      const anchor = (await trigger.boundingBox())!;
      return bounds.y >= 0 && bounds.y + bounds.height <= anchor.y;
    })
    .toBe(true);
  await page.mouse.click(2, 2);
  await expect(panel).toBeHidden();
});
