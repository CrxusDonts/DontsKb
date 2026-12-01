import type { InternalLinkSession, SlashSession } from '@dontskb/editor';
import type { VirtualElement } from '@floating-ui/dom';
import type { Editor } from '@tiptap/react';

export function menuAnchor(editor: Editor, session: SlashSession | InternalLinkSession): VirtualElement {
  return {
    contextElement: editor.view.dom,
    getBoundingClientRect() {
      try {
        const caret = editor.view.coordsAtPos(session.from);
        return new DOMRect(caret.left, caret.top, 0, caret.bottom - caret.top);
      } catch {
        return editor.view.dom.getBoundingClientRect();
      }
    },
  };
}
