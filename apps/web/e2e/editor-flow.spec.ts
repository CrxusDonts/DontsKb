import { expect, test } from '@playwright/test';

test('writes and restores a document through the real stack', async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('button', { name: 'Create new page' }).click();
  await page.getByRole('textbox', { name: '页面标题' }).fill('DontsKb 第一篇笔记');

  const editor = page.getByRole('textbox', { name: 'Document editor' });
  await editor.click();
  await editor.pressSequentially('/code');
  await expect(page.getByRole('option', { name: /Code block/ })).toBeVisible();
  await editor.press('Enter');

  const saveResponse = page.waitForResponse((response) => (
    response.request().method() === 'PATCH'
      && response.url().includes('/api/v1/documents/')
      && response.status() === 200
  ));
  await editor.pressSequentially('const ready = true;');
  await saveResponse;
  await expect(page.getByText('已保存')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByText('const ready = true;')).toBeVisible();

  await page.getByRole('button', { name: 'Collapse pages' }).click();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand pages' })).toBeVisible();
});
