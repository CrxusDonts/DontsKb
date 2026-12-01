import { expect, test } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`current navigation reveals its parent and scrolls only the tree (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/tests/e2e/fixtures/navigation-display.html');
    const scroll = page.getByRole('region', { name: '页面树滚动区域' });
    const editor = page.getByRole('textbox', { name: '正文编辑区' });
    const target = scroll.locator('[data-page-id="target"]');
    await expect(scroll.getByRole('button', { name: '展开页面：末尾目录' })).toHaveAttribute('aria-expanded', 'false');
    await expect(target).toHaveCount(0);
    await scroll.evaluate(element => {
      element.scrollTop = 0;
    });
    const before = await page.evaluate(() => window.scrollY);
    await page.getByRole('button', { name: '定位新页面' }).click();
    await expect(target.getByRole('button', { name: '缓存的新页面首句。', exact: true })).toHaveCount(1);
    await expect(target).toBeVisible();
    await expect(editor).toBeFocused();
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    const rowBounds = (await target.boundingBox())!;
    const scrollBounds = (await scroll.boundingBox())!;
    expect(rowBounds.y).toBeGreaterThanOrEqual(scrollBounds.y);
    expect(rowBounds.y + rowBounds.height).toBeLessThanOrEqual(scrollBounds.y + scrollBounds.height + 1);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await expect(target).toHaveClass(/(^|\s)page-target-flash(\s|$)/);
    await expect(target).not.toHaveClass(/(^|\s)page-target-flash(\s|$)/);
    await expect(page.getByText('正式标题：未命名页面')).toBeVisible();
  });
}
