import { expect, type Page } from '@playwright/test';

export async function selectSettingsCategory(page: Page, name: string) {
  const trigger = page.locator('.settings-category-trigger');
  if ((page.viewportSize()?.width ?? 1280) <= 840) {
    await expect(trigger).toBeVisible();
    if ((await trigger.getAttribute('aria-expanded')) === 'false') await trigger.click();
  }
  await page
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('button', { name, exact: true })
    .click();
}
