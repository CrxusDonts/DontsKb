import { expect, type Page } from '@playwright/test';

export async function setViewMode(page: Page, mode: 'browse' | 'edit') {
  const label = mode === 'edit' ? '编辑' : '浏览';
  const radio = page.getByRole('radio', { name: label, exact: true });
  if (await radio.isVisible()) await radio.click();
  else {
    await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
    await page.getByRole('button', { name: mode === 'edit' ? '编辑页面' : '完成编辑，返回浏览', exact: true }).click();
  }
  await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute(
    'contenteditable',
    mode === 'edit' ? 'true' : 'false',
  );
}
export async function enterEditMode(page: Page) {
  await setViewMode(page, 'edit');
}
