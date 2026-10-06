import { expect, type Page } from '@playwright/test';

/** Existing pages open in browse mode; editing requires the explicit toggle. */
export async function enterEditMode(page: Page) {
  if (await page.getByRole('button', { name: '编辑', exact: true }).isVisible())
    await page.getByRole('button', { name: '编辑', exact: true }).click();
  else {
    await page.getByLabel('更多页面操作').click();
    await page.getByRole('button', { name: '编辑页面', exact: true }).click();
  }
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
}
