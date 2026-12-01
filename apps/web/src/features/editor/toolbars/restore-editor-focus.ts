import type { Editor } from '@tiptap/react';

export function restoreEditorFocusOnClose(event: Event, editor: Editor, isComposing: () => boolean) {
  event.preventDefault();
  if (editor.isDestroyed || isComposing()) return;
  const { activeElement, body } = editor.view.dom.ownerDocument;
  // Radix runs this callback after exit. A newer menu or text field may already own focus.
  const oldTriggerFocused =
    event.target instanceof HTMLElement && activeElement?.getAttribute('aria-controls') === event.target.id;
  if (activeElement === body || oldTriggerFocused) editor.view.focus();
}
