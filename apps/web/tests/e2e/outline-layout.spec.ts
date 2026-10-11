import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite in-memory router fixture.');

for (const width of [1600, 1280, 1024, 390, 280]) {
  test(`detail tabs stay on one row without resizing content at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?outline&outline-labels');
    await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
    if (width < 720) await page.getByLabel('更多页面操作').click();
    await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
    const panel = page.getByRole(width < 1180 ? 'dialog' : 'complementary', { name: '页面详情', exact: true });
    if (width >= 1180) {
      await expect(page.locator('.workspace-drawer-backdrop')).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
      expect(await page.locator('.workspace-main').evaluate(element => Boolean(element.closest('[inert]')))).toBe(
        false,
      );
    }
    const tabs = panel.getByRole('tablist', { name: '页面详情分类', exact: true });
    await panel.getByRole('tab', { name: '引用', exact: true }).click();
    const originalWidth = (await panel.boundingBox())!.width;
    const originalTabsHeight = (await tabs.boundingBox())!.height;
    await panel.getByRole('tab', { name: '目录', exact: true }).click();
    expect((await panel.boundingBox())!.width).toBeCloseTo(originalWidth, 0);
    expect((await tabs.boundingBox())!.height).toBeCloseTo(originalTabsHeight, 0);
    const rows = await tabs
      .getByRole('tab')
      .evaluateAll(elements => elements.map(element => Math.round(element.getBoundingClientRect().y)));
    expect(new Set(rows).size).toBe(1);
    const outline = panel.getByRole('navigation', { name: '本文目录', exact: true });
    const section = outline.getByRole('button', { name: '1.2 发布版本与运行接口', exact: true });
    expect(
      await section.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element.querySelector('.document-outline-label')!);
        return range.getClientRects().length;
      }),
    ).toBe(1);
    await panel.getByRole('tab', { name: '目录', exact: true }).focus();
    await page.keyboard.press('End');
    const history = panel.getByRole('tab', { name: '历史', exact: true });
    await expect(history).toBeFocused();
    const historyBounds = (await history.boundingBox())!;
    const tabBounds = (await tabs.boundingBox())!;
    expect(historyBounds.x).toBeGreaterThanOrEqual(tabBounds.x);
    expect(historyBounds.x + historyBounds.width).toBeLessThanOrEqual(tabBounds.x + tabBounds.width);
    await page.keyboard.press('Home');
    await expect(panel.getByRole('tab', { name: '目录', exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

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
