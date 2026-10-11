import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const width of [1280, 1920]) {
  test(`image settings remain inside the paper with the assistant open at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html?workspace&media-settings&empty');
    await page.getByRole('button', { name: '助手', exact: true }).click();
    const image = page.locator('[data-blockid="image"]');
    const trigger = image.locator('summary');
    await image.hover();
    await trigger.click();
    const panel = image.getByRole('group', { name: '图片尺寸与对齐' });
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
    await panel.getByRole('combobox', { name: '图片对齐', exact: true }).click();
    await page.getByRole('option', { name: '右对齐', exact: true }).click();
    await expect(image.locator('details')).toHaveAttribute('open', '');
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
  await image.locator('summary').click();
  const panel = image.getByRole('group', { name: '图片尺寸与对齐' });
  await expect
    .poll(async () => {
      const bounds = (await panel.boundingBox())!;
      return bounds.x >= 0 && bounds.x + bounds.width <= 375 && bounds.y >= 0 && bounds.y + bounds.height <= 700;
    })
    .toBe(true);
  const trigger = image.locator('summary');
  await trigger.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().bottom - innerHeight + 24));
  await expect
    .poll(async () => {
      const bounds = (await panel.boundingBox())!;
      const anchor = (await trigger.boundingBox())!;
      return bounds.y >= 0 && bounds.y + bounds.height <= anchor.y;
    })
    .toBe(true);
  await page.mouse.click(190, 20);
  await expect(panel).toBeHidden();
});

test('assistant accepts a natural request without asking for a work mode', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual&empty');
  const composer = page.locator('[data-slot="prompt-input"]');
  await expect(page.getByRole('group', { name: '助手工作方式' })).toHaveCount(0);
  const input = composer.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('先解释这篇文章，再帮我精简重复内容');
  await composer.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
  const request = await page.evaluate(() => window.agentFixture.submissions[0]);
  expect(request?.mode).toBe('auto');
  expect(request?.editTargetDocumentId).toBe('current');
  expect(request?.text).toBe('先解释这篇文章，再帮我精简重复内容');
});
