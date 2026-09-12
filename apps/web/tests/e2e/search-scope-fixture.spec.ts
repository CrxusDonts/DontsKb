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
    const dialog = page.getByRole('dialog', { name: '搜索知识库' });
    await expect(dialog.getByRole('option')).toHaveCount(2);
    await expect(dialog.getByText('卡片 · 标题命中')).toBeVisible();
    await expect(dialog.getByText('页面 · 标题命中')).toBeVisible();
    await expect(dialog).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath(`search-${viewport.width}.png`) });
    await dialog.getByRole('button', { name: '卡片', exact: true }).click();
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toBeEnabled();
    const input = dialog.getByRole('combobox', { name: '搜索页面和卡片' });
    await input.focus();
    await input.press('ArrowDown');
    await expect(dialog.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    await input.press('Enter');
    await expect(page.getByRole('status', { name: '已打开页面' })).toHaveText('/captures/fixture-capture');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
  });
}
