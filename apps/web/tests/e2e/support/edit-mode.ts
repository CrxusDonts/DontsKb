import { expect, type Page } from '@playwright/test';

export async function enterEditMode(page: Page) {
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
}
