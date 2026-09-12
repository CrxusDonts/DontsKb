import { expect, type Page } from '@playwright/test';

/** Existing pages open in browse mode; editing requires the explicit toggle. */
export async function enterEditMode(page: Page) {
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
}
