import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory router fixture.');

test('desktop navigation remains pinned and the long outline scrolls independently', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  if ((page.viewportSize()?.width ?? 1600) < 720) await page.getByLabel('更多页面操作').click();
  if (!(await page.getByRole('tab', { name: '目录', exact: true }).isVisible()))
    await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
  await page.getByRole('tab', { name: '目录', exact: true }).click();
  const panel = page.getByRole('navigation', { name: '本文目录', exact: true });
  await expect(panel.getByRole('button', { name: '章节 1', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '正文编辑器', exact: true }).hover();
  await page.mouse.wheel(0, 3500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  const header = page.getByRole('button', { name: '收起页面列表' });
  await expect(header).toBeInViewport();
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(901);
  const before = await page.evaluate(() => scrollY);
  await panel.hover();
  await page.mouse.wheel(0, 2500);
  await expect(panel.getByRole('button', { name: '章节 45', exact: true })).toBeInViewport();
  await expect(header).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await header.click();
  await expect(page.getByRole('button', { name: '展开页面列表' })).toBeInViewport();
});

for (const width of [1600, 390]) {
  test(`outline jumps immediately and repeatedly even with a stalled checkpoint at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(editor).toBeVisible();
    if ((page.viewportSize()?.width ?? 1600) < 720) await page.getByLabel('更多页面操作').click();
    if (!(await page.getByRole('tab', { name: '目录', exact: true }).isVisible()))
      await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
    await page.getByRole('tab', { name: '目录', exact: true }).click();
    const panel = page.getByRole('navigation', { name: '本文目录', exact: true });
    await panel.getByRole('button', { name: '章节 8', exact: true }).click();
    const target = editor.locator('[data-blockid="section-7"]');
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const heading = await target.boundingBox();
        const header = await page.locator('.workspace-topbar').boundingBox();
        return heading !== null && header !== null && heading.y >= header.y + header.height;
      })
      .toBe(true);
    if (width < 720) await expect(panel).not.toBeVisible();
    await editor.hover();
    await page.mouse.wheel(0, 2500);
    await expect(target).not.toBeInViewport();
    if ((page.viewportSize()?.width ?? 1600) < 720) await page.getByLabel('更多页面操作').click();
    if (!(await page.getByRole('tab', { name: '目录', exact: true }).isVisible()))
      await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
    await page.getByRole('tab', { name: '目录', exact: true }).click();
    await panel.getByRole('button', { name: '章节 8', exact: true }).click();
    await expect(target).toBeInViewport({ ratio: 1 });
  });
}
