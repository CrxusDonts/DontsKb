import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';
import { expectCaretAtParagraphEnd } from './support/editor-selection';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a moved paragraph keeps its caret and shows its destination with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    const paragraphs = editor.locator(':scope > p');
    const moved = editor.locator('[data-blockid="last"]');
    await moved.click();
    await page.keyboard.press('End');
    await expectCaretAtParagraphEnd(editor, 'last', 'Last paragraph');
    const content = () => editor.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.getJSON());
    const before = await content();
    await page.keyboard.press('ControlOrMeta+Shift+ArrowUp');
    await expect(paragraphs.first()).toHaveAttribute('data-blockid', 'last');
    await expect(moved).toHaveClass(/block-move-target/, { timeout: 1200 });
    await expect(moved).toHaveCSS('outline-style', 'solid');
    await expect(moved).toHaveCSS('animation-name', reducedMotion === 'reduce' ? 'none' : 'block-move-arrival');
    await expectCaretAtParagraphEnd(editor, 'last', 'Last paragraph');
    await expect(moved).not.toHaveClass(/block-move-target/);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(content).toEqual(before);
    await expect(editor.locator('.block-move-target')).toHaveCount(0);
  });
}

test('dropping a group marks only its new position and preserves the block selection', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?writing');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const first = editor.locator('[data-blockid="search-start"]');
  const last = editor.locator('[data-blockid="search-end"]');
  await first.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(editor.locator('.ProseMirror-selectednoderange')).toHaveCount(2);
  await first.hover();
  const handle = page.getByRole('button', { name: '块操作', exact: true });
  const box = (await last.boundingBox())!;
  await handle.dragTo(last, { targetPosition: { x: 10, y: box.height - 2 } });
  await expect(editor.locator(':scope > :first-child')).toHaveAttribute('data-blockid', 'search-end');
  await expect(editor.locator('.block-move-target')).toHaveCount(2, { timeout: 1200 });
  await expect(first).toHaveClass(/ProseMirror-selectednoderange/);
  await expect(editor.locator('[data-blockid="fold"]')).toHaveClass(/ProseMirror-selectednoderange/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator(':scope > :first-child')).toHaveAttribute('data-blockid', 'search-start');
  await expect(editor.locator('.block-move-target')).toHaveCount(0);
});
