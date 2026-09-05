import { expect, test } from '@playwright/test';

test('writes and restores a document through the real stack', async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }
  expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });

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
  const code = editor.locator('pre > code');
  await expect(code).toHaveText('const ready = true;');

  const saveStatus = page.getByLabel('Save status');
  await expect(saveStatus).toHaveText(/已保存/);
  expect(await saveStatus.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const center = {
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2,
    };
    const topmost = document.elementFromPoint(center.x, center.y);
    return topmost === element || (topmost !== null && element.contains(topmost));
  })).toBe(true);

  await page.reload();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByRole('textbox', { name: 'Document editor' }).locator('pre > code'))
    .toHaveText('const ready = true;');

  await page.getByRole('button', { name: 'Collapse pages' }).click();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand pages' })).toBeVisible();
});
