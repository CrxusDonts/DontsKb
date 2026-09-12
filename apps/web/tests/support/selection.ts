import { fireEvent } from '@testing-library/react';

export function selectTextRange(editor: HTMLElement, from: number, to = from): void {
  const text = editor.querySelector('p')?.firstChild;
  if (text === undefined || text === null) {
    throw new Error('Expected an editable paragraph text node');
  }
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event('selectionchange'));
}

export function placeCursorAtEnd(editor: HTMLElement): void {
  const text = editor.querySelector('p')?.firstChild;
  selectTextRange(editor, text?.textContent?.length ?? 0);
}
