import { expect, test } from '@playwright/test';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixtures.');
for (const width of [320, 390, 1440]) {
  test(`history errors, pagination retry and filtering stay usable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/tests/fixtures/history-ux.html');
    await expect(page.getByRole('status').filter({ hasText: '正在读取会话' })).toContainText('正在读取会话');
    await expect(page.getByRole('alert')).toContainText('会话历史暂时无法读取');
    await expect(page.getByText('没有找到会话。')).toHaveCount(0);
    await page.getByRole('button', { name: '重试读取会话' }).click();
    await expect(page.getByRole('button', { name: /关于写作的讨论/ })).toBeVisible();
    await page.getByRole('button', { name: '加载更多' }).click();
    await expect(page.getByRole('alert')).toContainText('更多会话暂时无法读取');
    await page.getByRole('button', { name: /关于写作的讨论/ }).click();
    await expect(page.getByRole('status', { name: '已打开会话' })).toHaveText('one');
    await page.getByRole('button', { name: '重试加载更多' }).click();
    await expect(page.getByRole('button', { name: /更多会话已恢复/ })).toBeVisible();
    const search = page.getByRole('textbox', { name: '搜索标题和消息' });
    await search.fill('新的主题');
    await expect(page.getByRole('button', { name: /与 新的主题 匹配的会话/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /关于写作的讨论/ })).toHaveCount(0);
    await expect(search).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`history-${width}.png`) });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await page.screenshot({ path: info.outputPath(`history-${width}-dark.png`) });
  });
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
    const dialog = page.getByRole('dialog', { name: '搜索知识库' });
    await expect(dialog.getByRole('option')).toHaveCount(2);
    await dialog.getByRole('button', { name: '卡片', exact: true }).click();
    const input = dialog.getByRole('combobox', { name: '搜索页面和卡片' });
    await input.fill('');
    await expect(dialog.getByText('输入关键词搜索卡片。')).toBeVisible();
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await dialog.getByRole('button', { name: '筛选', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: '筛选标签' })).toBeDisabled();
    await input.fill('alpha');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: '关闭搜索' })).toBeInViewport();
    await expect(dialog.locator('footer')).toBeInViewport();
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
      const dialog = page.getByRole('dialog', { name: '搜索知识库' });
      const input = dialog.getByRole('combobox', { name: '搜索页面和卡片' });
      await dialog.getByRole('button', { name: '筛选', exact: true }).click();
      await expect(input).toHaveAttribute('aria-busy', 'false');
      await input.press('ArrowDown');
      await expect(dialog.getByRole('option').first()).toBeInViewport({ ratio: 1 });
      const surface = (await dialog.boundingBox())!;
      const footer = (await dialog.locator('footer').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThanOrEqual(surface.y + surface.height);
      await expect(dialog.getByRole('button', { name: '关闭搜索' })).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(input).toBeFocused();
      await page.screenshot({ path: info.outputPath(`touch-search-${viewport.width}.png`) });
      await input.press('Escape');
      await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
    });
  }
});
