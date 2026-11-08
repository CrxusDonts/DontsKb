import { expect, type Page } from '@playwright/test';

export async function selectSettingsCategory(page: Page, name: string) {
  const trigger = page.getByRole('combobox', { name: '设置分类', exact: true });
  if (await trigger.isVisible()) {
    await trigger.click();
    await page.getByRole('option', { name, exact: true }).click();
  } else {
    await page
      .getByRole('navigation', { name: '设置分类', exact: true })
      .getByRole('button', { name, exact: true })
      .click();
  }
  await expect(
    page.getByRole('region', { name: '设置', exact: true }).getByRole('heading', { name, exact: true }),
  ).toBeVisible();
}
