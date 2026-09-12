import { selectDocumentWithKeyboard } from './support/select-document';
import { expect, test } from '@playwright/test';
import { writeNativeClipboard, prepareNativeClipboard } from './support/clipboard';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated editor fixtures.');
const errors = new WeakMap<object, string[]>();
test.beforeEach(({ page }) => {
  const pageErrors: string[] = [];
  errors.set(page, pageErrors);
  page.on('pageerror', error => pageErrors.push(error.message));
});
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

for (const width of [1600, 375]) {
  test(`table insertion, cell navigation, row operations and undo at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').click();
    await page.keyboard.type('/table');
    await page.getByRole('option', { name: /表格/ }).click();
    const table = editor.locator('table');
    await expect(table.locator('tr')).toHaveCount(3);
    await expect(table.locator('th')).toHaveCount(3);
    await page.keyboard.type('Name');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Value');
    await expect(table.locator('th').nth(0)).toHaveText('Name');
    await expect(table.locator('th').nth(1)).toHaveText('Value');
    await page.getByRole('button', { name: '下方插入行', exact: true }).click();
    await expect(table.locator('tr')).toHaveCount(4);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(table.locator('tr')).toHaveCount(3);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(table.locator('tr')).toHaveCount(4);
    await page.getByRole('button', { name: '右侧插入列', exact: true }).click();
    await expect(table.locator('tr').first().locator('th, td')).toHaveCount(4);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.table-toolbar summary').click();
    await expect(page.getByRole('button', { name: '删除表格', exact: true })).toBeVisible();
    await expect
      .poll(() =>
        page.locator('.table-more-actions').evaluate(el => {
          const rect = el.getBoundingClientRect();
          return rect.x >= 0 && rect.right <= innerWidth && rect.y >= 0 && rect.bottom <= innerHeight;
        }),
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.table-toolbar details')).not.toHaveAttribute('open', '');
  });
}

test('HTML and Markdown tables paste structurally and survive native copy into another editor', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await writeNativeClipboard(page, '| Name | Value |\n| --- | --- |\n| MinIO | S3 |');
  await editor.locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('table')).toContainText('MinIO');
  // Select the table together with the trailing paragraph through native editor selection.
  await selectDocumentWithKeyboard(page, editor);
  await prepareNativeClipboard(page);
  await page.keyboard.press('ControlOrMeta+c');
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  await editor.locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('table')).toContainText('MinIO');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('table')).toHaveCount(0);
  await writeNativeClipboard(
    page,
    'Name\tValue\nHTML\tS3',
    '<table><tr><th>Name</th><th>Value</th></tr><tr><td><b>HTML</b></td><td>S3</td></tr></table>',
  );
  await editor.locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('table strong')).toHaveText('HTML');
});

test('multiple blocks convert through the block menu and undo restores both paragraphs', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const first = editor.locator('p').first();
  await first.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await first.hover();
  await page.getByRole('button', { name: '块操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '待办列表', exact: true }).click();
  await expect(editor.getByRole('checkbox')).toHaveCount(2);
  await expect(editor.locator('li').first()).toContainText('First paragraph');
  await expect(editor.locator('li').nth(1)).toContainText('Last paragraph');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('li')).toHaveCount(0);
  await expect(editor.locator('p').first()).toHaveText('First paragraph');
  await expect(editor.locator('p').nth(1)).toHaveText('Last paragraph');
});

test('column resize changes rendered widths and read-only tables keep their layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?table');
  const table = page.locator('.document-editor table');
  const firstCell = table.locator('th').first();
  const before = (await firstCell.boundingBox())!;
  await page.mouse.move(before.x + before.width - 1, before.y + 8);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width + 100, before.y + 8, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await firstCell.boundingBox())!.width).toBeGreaterThan(before.width + 50);
  await page.goto('/tests/e2e/fixtures/editor-controls.html?table&readonly');
  await expect(table).toContainText('MinIO');
  await table.locator('td').first().click();
  await expect(page.getByRole('group', { name: '表格操作' })).toHaveCount(0);
  await expect(page.locator('.document-editor .tableWrapper')).toHaveCount(1);
});
