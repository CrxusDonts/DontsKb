import type { Editor } from '@tiptap/react';
import { useEffect } from 'react';
import { prefersReducedMotion, REDUCED_MOTION_QUERY, subscribeMediaQuery } from '../../ui/use-media-query';

const hints = ['开始写作，输入 / 插入内容…', '输入 [[ 链接到其他页面…'] as const;
const interval = 8_000;

/** Change only placeholder presentation: no document transaction, selection change or React render. */
export function watchEmptyEditorHint(editor: Editor): () => void {
  const element = editor.view.dom;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let composing = editor.view.composing;
  let index = 0;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const eligible = () =>
    !editor.isDestroyed &&
    editor.isEditable &&
    editor.isEmpty &&
    !editor.isFocused &&
    !composing &&
    !prefersReducedMotion();
  const present = () => element.style.setProperty('--empty-editor-hint', JSON.stringify(hints[index]));
  const sync = () => {
    clear();
    if (prefersReducedMotion() || !editor.isEmpty || !editor.isEditable) {
      element.style.removeProperty('--empty-editor-hint');
      index = 0;
    } else if (!element.style.getPropertyValue('--empty-editor-hint')) {
      present();
    }
    if (!eligible()) return;
    timer = setTimeout(() => {
      if (!eligible()) return;
      index = (index + 1) % hints.length;
      present();
      sync();
    }, interval);
  };
  const compositionStart = () => {
    composing = true;
    clear();
  };
  const compositionEnd = () => {
    composing = false;
    sync();
  };
  editor.on('focus', sync);
  editor.on('blur', sync);
  editor.on('transaction', sync);
  element.addEventListener('compositionstart', compositionStart);
  element.addEventListener('compositionend', compositionEnd);
  const unsubscribeMotion = subscribeMediaQuery(REDUCED_MOTION_QUERY, sync);
  sync();
  return () => {
    clear();
    editor.off('focus', sync);
    editor.off('blur', sync);
    editor.off('transaction', sync);
    element.removeEventListener('compositionstart', compositionStart);
    element.removeEventListener('compositionend', compositionEnd);
    unsubscribeMotion();
    element.style.removeProperty('--empty-editor-hint');
  };
}

export function useEmptyEditorHint(editor: Editor, editable: boolean) {
  useEffect(() => (editable ? watchEmptyEditorHint(editor) : undefined), [editor, editable]);
}
