import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixtures.');
for (const _width of [320, 390, 1440]) {
}
for (const viewport of [
  { width: 320, height: 568 },
  { width: 768, height: 390 },
  { width: 1440, height: 900 },
]) {
  test(`search stays inside a ${viewport.width} by ${viewport.height} viewport with expanded filters`, async ({
    page,
  }, info) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/tests/e2e/fixtures/ui-overlays.html');
    await page.getByRole('button', { name: '打开搜索检查' }).click();
    const dialog = page.getByRole('dialog', { name: '命令面板' });
    await expect(dialog.getByRole('option')).toHaveCount(2);
    await dialog.getByRole('radio', { name: '卡片', exact: true }).click();
    const input = dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await input.fill('');
    await expect(dialog.getByText('输入关键词搜索卡片')).toBeVisible();
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await dialog.getByRole('button', { name: '筛选', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '筛选更新时间' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '筛选标签' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await input.fill('alpha');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await dialog.getByRole('radio', { name: '页面', exact: true }).click();
    await dialog.getByRole('button', { name: '筛选', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '筛选标签' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog.getByRole('button', { name: '关闭' })).toBeInViewport();
    const footer = dialog.locator('[data-slot=command-footer]');
    if (viewport.width < 640) await expect(footer).toBeHidden();
    else await expect(footer).toBeInViewport();
    await expect(dialog.getByRole('option').first()).toBeInViewport({ ratio: 1 });
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(await dialog.evaluate(node => getComputedStyle(node).padding)).toBe('0px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`search-${viewport.width}.png`) });
    await input.press('Escape');
    await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
  });
}

test.describe('touch search in short viewports', () => {
  test.use({ hasTouch: true });
  for (const viewport of [
    { width: 768, height: 390 },
    { width: 390, height: 320 },
  ]) {
    test(`touch search keeps results and actions reachable at ${viewport.width} by ${viewport.height}`, async ({
      page,
    }, info) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/tests/e2e/fixtures/ui-overlays.html');
      await page.getByRole('button', { name: '打开搜索检查' }).click();
      const dialog = page.getByRole('dialog', { name: '命令面板' });
      const input = dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' });
      await dialog.getByRole('radio', { name: '页面', exact: true }).click();
      await expect(input).toHaveAttribute('aria-busy', 'false');
      await input.press('ArrowDown');
      await expect(dialog.getByRole('option').first()).toBeInViewport({ ratio: 1 });
      await expect(dialog.locator('[data-slot=command-footer]')).toBeHidden();
      await expect(dialog.getByRole('button', { name: '筛选' })).toBeInViewport({ ratio: 1 });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await expect(dialog.getByRole('button', { name: '关闭' })).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(input).toBeFocused();
      await page.screenshot({ path: info.outputPath(`touch-search-${viewport.width}.png`) });
      await input.press('Escape');
      await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
    });
  }
});
