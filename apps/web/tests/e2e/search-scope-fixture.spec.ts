import { expect, test } from '@playwright/test';

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`unified search scope and capture keyboard navigation at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/tests/e2e/fixtures/ui-overlays.html');
    const trigger = page.getByRole('button', { name: '打开搜索检查' });
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: '命令面板' });
    await expect(dialog.getByRole('option')).toHaveCount(2);
    const first = dialog.getByRole('group', { name: '搜索结果' }).getByRole('option').first();
    await expect(first).toContainText('一轮对话为什么有两次 turn_end？');
    const hit = dialog.locator('[data-search-snippet] mark');
    await expect(hit).toHaveText('turn_end');
    await expect(hit).toBeInViewport({ ratio: 1 });
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(dialog).toBeInViewport();
    if (viewport.width >= 640) {
      const preview = dialog.getByRole('complementary', { name: '结果预览' });
      await expect(preview).toContainText('一轮对话为什么有两次 turn_end？');
      await page.keyboard.press('ArrowDown');
      await expect(preview.locator('mark')).toHaveText('turn_end');
      await page.screenshot({ path: test.info().outputPath('search-preview.png') });
      await page.keyboard.press('ArrowUp');
      await expect(first).toHaveAttribute('aria-selected', 'true');
    }
    await page.screenshot({ path: test.info().outputPath(`search-${viewport.width}.png`) });
    await dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' }).press('Enter');
    await expect(page.getByRole('status', { name: '已打开页面' })).toHaveText('/captures/fixture-capture');
    await expect(dialog).toBeHidden();
    await trigger.press('Enter');
    await expect(first).toBeVisible();
    await dialog.getByRole('radio', { name: '卡片', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('正在搜索');
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
    const input = dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await input.focus();
    await input.press('ArrowDown');
    await expect(dialog.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    await input.press('Enter');
    await expect(page.getByRole('status', { name: '已打开页面' })).toHaveText('/captures/fixture-capture');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
  });
}
