import { enterEditMode } from './support/edit-mode';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');

for (const empty of [false, true]) {
  test(`opens ready for paragraph and blank-area clicks (${empty ? 'empty' : 'text'})`, async ({ page }) => {
    await page.goto(`/tests/e2e/fixtures/editor-controls.html?host${empty ? '&empty' : ''}`);
    const editor = page.getByRole('textbox', { name: '正文编辑器' });
    await enterEditMode(page);
    await expect(page.getByRole('radio', { name: /^(浏览|编辑)$/ })).toHaveCount(0);
    await editor.locator('p').first().click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('focus check');
    await expect(editor).toContainText('focus check');
    await editor.click({ position: { x: 80, y: 180 } });
    await expect(editor).toBeFocused();
    await expect(editor).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)');
    await page.keyboard.insertText('blank click');
    await expect(editor).toContainText('blank click');
  });
}

test('title Enter moves the caret to the beginning without remounting the editor', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?host');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await enterEditMode(page);
  const original = await editor.elementHandle();
  await editor.locator('p').last().click();
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.fill('标题修改');
  await title.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('开头');
  await expect(editor.locator('p').first()).toHaveText('开头First paragraph');
  expect(await original!.evaluate(node => node === document.querySelector('[aria-label="正文编辑器"]'))).toBe(true);
});
