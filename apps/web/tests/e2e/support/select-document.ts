import type { Editor } from '@tiptap/react';
import type { Locator, Page } from '@playwright/test';

/** Exercise the public shortcut until its progressive scope reaches the whole document. */
export async function selectDocumentWithKeyboard(page: Page, editor: Locator) {
  for (let depth = 0; depth < 32; depth += 1) {
    await page.keyboard.press('ControlOrMeta+a');
    if (
      await editor.evaluate(
        element => (element as HTMLElement & { editor: Editor }).editor.state.selection.toJSON().type === 'all',
      )
    )
      return;
  }
  throw new Error('Progressive select-all did not reach the document');
}
