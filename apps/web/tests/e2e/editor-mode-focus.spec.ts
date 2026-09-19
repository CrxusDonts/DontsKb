import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');

for (const empty of [false, true]) {
  test(`first browse to edit transition accepts clicks (${empty ? 'empty' : 'text'})`, async ({ page }) => {
    await page.goto(`/tests/e2e/fixtures/editor-controls.html?host&view-mode&readonly${empty ? '&empty' : ''}`);
    const editor = page.getByRole('textbox', { name: '正文编辑器' });
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await editor.locator('p').first().click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('focus check');
    await expect(editor).toContainText('focus check');
    await page.getByRole('button', { name: '浏览', exact: true }).click();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await editor.click({ position: { x: 80, y: 180 } });
    await expect(editor).toBeFocused();
    await expect(editor).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)');
    await page.keyboard.insertText('blank click');
    await expect(editor).toContainText('blank click');
  });
}
