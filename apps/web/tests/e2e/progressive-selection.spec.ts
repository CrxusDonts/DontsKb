import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import { prepareNativeClipboard, expectNativeClipboard } from './support/clipboard';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('progressive selection copies local text, climbs columns, deletes and undoes the document', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?columns');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const left = page.locator('[data-blockid="review-left-text"]');
  const original = await editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.getJSON());
  const scope = () =>
    editor.evaluate(el => {
      const selection = (el as HTMLElement & { editor: Editor }).editor.state.selection;
      return 'node' in selection ? (selection.node as { type: { name: string } }).type.name : selection.toJSON().type;
    });
  await prepareNativeClipboard(page);
  await left.click();
  await page.keyboard.press('ControlOrMeta+a');
  await expect.poll(scope).toBe('text');
  await page.keyboard.press('ControlOrMeta+c');
  await expectNativeClipboard(page, (await left.textContent())!);
  await left.click();
  await page.keyboard.press('ArrowLeft');
  await expect
    .poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.empty))
    .toBe(true);
  for (const expected of ['text', 'column', 'columns', 'all', 'all']) {
    await page.keyboard.press('ControlOrMeta+a');
    await expect.poll(scope).toBe(expected);
  }
  await page.keyboard.press('Backspace');
  await expect(editor.locator('.columns-node')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.getJSON()))
    .toEqual(original);
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('仅修改标题');
  await expect(title).toHaveValue('仅修改标题');
  await expect
    .poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.getJSON()))
    .toEqual(original);
});

test('code first selects only source and resets after moving to another block', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const source = editor.locator('pre code');
  await source.locator('.hljs-keyword').first().click();
  await expect
    .poll(() =>
      editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.$from.parent.type.name),
    )
    .toBe('codeBlock');
  await page.keyboard.press('ControlOrMeta+a');
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const e = (el as HTMLElement & { editor: Editor }).editor;
        return e.state.doc.textBetween(e.state.selection.from, e.state.selection.to, '\n');
      }),
    )
    .toBe(await source.textContent());
  await page.keyboard.press('ControlOrMeta+a');
  await expect
    .poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.toJSON().type))
    .toBe('all');
  await page.locator('[data-blockid="reading-end"]').click();
  await expect
    .poll(() => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.state.selection.empty))
    .toBe(true);
  await page.keyboard.press('ControlOrMeta+a');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('代码之后');
});
