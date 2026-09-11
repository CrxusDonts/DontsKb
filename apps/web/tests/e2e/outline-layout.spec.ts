import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory router fixture.');

test('desktop details remain pinned and the long outline scrolls independently', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  const panel = page.getByRole('complementary', { name: '页面详情' });
  await expect(panel.getByRole('button', { name: '章节 1', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).hover();
  await page.mouse.wheel(0, 3500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  const header = panel.getByRole('button', { name: '关闭页面详情面板' });
  await expect(header).toBeInViewport();
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(901);
  const before = await page.evaluate(() => scrollY);
  await panel.getByRole('tabpanel').hover();
  await page.mouse.wheel(0, 2500);
  await expect(panel.getByRole('button', { name: '章节 45', exact: true })).toBeInViewport();
  await expect(header).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await header.click();
  await expect(page.getByRole('button', { name: '展开页面详情' })).toBeInViewport();
});

for (const width of [1600, 390]) {
  test(`outline jumps immediately and repeatedly even with a stalled checkpoint at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(editor).toBeVisible();
    if (width < 1440) await page.getByRole('button', { name: '展开页面详情' }).click();
    const panel = page.getByRole('complementary', { name: '页面详情' });
    await panel.getByRole('button', { name: '章节 8', exact: true }).click();
    const target = editor.locator('[data-blockid="section-7"]');
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        target.evaluate(el =>
          Math.abs(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 - innerHeight / 2),
        ),
      )
      .toBeLessThan(80);
    if (width < 1440) await expect(panel).toHaveCount(0);
    await editor.hover();
    await page.mouse.wheel(0, 2500);
    await expect(target).not.toBeInViewport();
    if (width < 1440) await page.getByRole('button', { name: '展开页面详情' }).click();
    await panel.getByRole('button', { name: '章节 8', exact: true }).click();
    await expect(target).toBeInViewport({ ratio: 1 });
  });
}
