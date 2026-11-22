import { expect, type Page } from '@playwright/test';

export async function openDetails(page: Page) {
  await page.locator('[data-shell-top-bar]').waitFor();
  const direct = page.getByRole('button', { name: '展开页面详情', exact: true });
  if (await direct.isVisible()) {
    await direct.click();
    return direct;
  }
  const more = page.getByRole('button', { name: '更多页面操作', exact: true });
  await more.click();
  await page.getByRole('button', { name: '页面详情', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '页面详情', exact: true })).toBeVisible();
  return more;
}
