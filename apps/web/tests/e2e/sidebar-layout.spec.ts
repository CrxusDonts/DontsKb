import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory Vite fixture.');

for (const width of [1440, 833]) {
  test(`sidebar resizes, persists and resets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?deep-tree');
    const sidebar = page.getByRole('navigation', { name: '页面列表' });
    const separator = page.getByRole('separator', { name: '调整页面列表宽度' });
    await expect(separator).toBeVisible();
    expect(await separator.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.right - 1, 400));
    })).toBe(true);
    const bounds = (await separator.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 70, 400, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(318, 0);
    await page.reload();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(318, 0);
    await separator.focus();
    await page.keyboard.press('Home');
    await expect(separator).toHaveAttribute('aria-valuenow', '220');
    await page.keyboard.press('ArrowRight');
    await expect(separator).toHaveAttribute('aria-valuenow', '230');
    const cancelBounds = (await separator.boundingBox())!;
    await page.mouse.move(cancelBounds.x + cancelBounds.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(cancelBounds.x + cancelBounds.width / 2 + 60, 400, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(separator).toHaveAttribute('aria-valuenow', '230');
    await separator.dblclick();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(248, 0);
    await page.getByRole('button', { name: '收起页面列表' }).click();
    await expect(separator).toHaveCount(0);
    await page.getByRole('button', { name: '展开页面列表' }).click();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(248, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [1440, 375, 667]) {
  test(`deep tree scrolls within the sidebar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 667 ? 375 : 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?deep-tree');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const scroll = page.getByRole('region', { name: '页面树滚动区域' });
    const heading = page.getByRole('button', { name: '搜索页面' });
    const before = await heading.boundingBox();
    await expect(scroll).toBeVisible();
    await expect(scroll.locator('[data-page-id="tree-8"]')).toHaveCount(1);
    await expect(scroll).toHaveCSS('scrollbar-width', 'none');
    expect(await scroll.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await scroll.hover();
    await page.mouse.wheel(500, 0);
    await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    const label = scroll.locator('[data-page-id="tree-8"] .page-link span');
    expect((await label.boundingBox())!.width).toBeGreaterThan(60);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await heading.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width < 720) await expect(page.getByRole('separator', { name: '调整页面列表宽度' })).toHaveCount(0);
  });
}
