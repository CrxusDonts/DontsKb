import { expect, type Locator } from '@playwright/test';
import type { Editor } from '@tiptap/react';

/** Wait for both browser selectionchange and ProseMirror's selection observer. */
export async function expectCaretAtParagraphEnd(editor: Locator, blockId: string, text: string) {
  await expect
    .poll(() =>
      editor.evaluate(
        (el, { blockId, text }) => {
          const e = (el as HTMLElement & { editor: Editor }).editor;
          const native = window.getSelection();
          const selection = e.state.selection;
          if (!native?.isCollapsed || !native.anchorNode || !el.contains(native.anchorNode) || !selection.empty)
            return false;
          const parent = selection.$from.parent;
          if (
            parent.attrs.blockId !== blockId ||
            parent.textContent !== text ||
            selection.$from.parentOffset !== parent.content.size
          )
            return false;
          return e.view.posAtDOM(native.anchorNode, native.anchorOffset) === selection.from;
        },
        { blockId, text },
      ),
    )
    .toBe(true);
}
