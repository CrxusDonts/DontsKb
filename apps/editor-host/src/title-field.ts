import { isImeComposing } from '@dontskb/editor/browser/ime';
import type { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';

const TITLE_LINE_BREAKS = /[\r\n]+/g;

export function normalizeTitleValue(value: string): string {
  return value.replace(TITLE_LINE_BREAKS, ' ');
}

export interface TitleFieldOptions {
  titleInput: HTMLTextAreaElement;
  rootElement: HTMLElement;
  bodyElement: HTMLElement;
  getEditor: () => Editor | undefined;
  isComposing: () => boolean;
  isReadOnly: () => boolean;
  isMenuOpen: () => boolean;
  onComposingChange: () => void;
  onFocus: () => void;
  onTitleChanged: (title: string) => void;
  focusBodyStart: () => boolean;
}

export interface TitleFieldController {
  isComposing: () => boolean;
  isDirty: () => boolean;
  value: () => string;
  resize: () => void;
  syncEditability: () => void;
  focus: (position?: 'start' | 'end') => boolean;
  reset: (title: string, show: boolean) => void;
  syncBaseline: () => void;
  hide: () => void;
  setTitle: (title: string) => boolean;
}

export function createTitleField(options: TitleFieldOptions): TitleFieldController {
  const {
    titleInput,
    rootElement,
    bodyElement,
    getEditor,
    isComposing,
    isReadOnly,
    isMenuOpen,
    onComposingChange,
    onFocus,
    onTitleChanged,
    focusBodyStart,
  } = options;

  let titleComposing = false;
  let baselineTitle = '';
  let lastEmittedTitle = '';

  function resize(): void {
    if (titleInput.hidden) return;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    titleInput.style.height = 'auto';
    if (titleInput.scrollHeight > 0) {
      titleInput.style.height = `${titleInput.scrollHeight}px`;
    }
    if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
      window.scrollTo(scrollX, scrollY);
    }
  }

  function normalizeTitleInput(): void {
    if (titleComposing) return;
    const raw = titleInput.value;
    if (!/[\r\n]/.test(raw)) return;
    const start = titleInput.selectionStart ?? raw.length;
    const end = titleInput.selectionEnd ?? raw.length;
    const direction = titleInput.selectionDirection ?? 'none';
    const next = normalizeTitleValue(raw);
    const nextStart = normalizeTitleValue(raw.slice(0, start)).length;
    const nextEnd = normalizeTitleValue(raw.slice(0, end)).length;
    titleInput.value = next;
    titleInput.setSelectionRange(nextStart, nextEnd, direction);
  }

  function emitTitleIfChanged(): void {
    const editor = getEditor();
    if (titleComposing || titleInput.readOnly || !editor?.isEditable) return;
    const next = titleInput.value;
    if (next === lastEmittedTitle) return;
    lastEmittedTitle = next;
    onTitleChanged(next);
  }

  function syncEditability(): void {
    const locked = isReadOnly() || !getEditor()?.isEditable;
    titleInput.readOnly = locked;
    titleInput.setAttribute('aria-readonly', String(locked));
  }

  function focus(position: 'start' | 'end' = 'end'): boolean {
    const editor = getEditor();
    if (!editor?.isEditable || isComposing() || editor.view.composing || titleInput.hidden || titleInput.readOnly) {
      return false;
    }
    titleInput.focus({ preventScroll: true });
    const offset = position === 'start' ? 0 : titleInput.value.length;
    titleInput.setSelectionRange(offset, offset);
    return document.activeElement === titleInput;
  }

  titleInput.addEventListener('compositionstart', () => {
    titleComposing = true;
    onFocus();
    onComposingChange();
  });
  titleInput.addEventListener('compositionend', () => {
    titleComposing = false;
    normalizeTitleInput();
    resize();
    onComposingChange();
    emitTitleIfChanged();
  });
  titleInput.addEventListener('focus', onFocus);
  titleInput.addEventListener('paste', event => {
    if (titleInput.readOnly || titleComposing) return;
    const text = event.clipboardData?.getData('text/plain');
    if (typeof text !== 'string' || !/[\r\n]/.test(text)) return;
    event.preventDefault();
    const normalized = normalizeTitleValue(text);
    const start = titleInput.selectionStart ?? titleInput.value.length;
    const end = titleInput.selectionEnd ?? titleInput.value.length;
    titleInput.setRangeText(normalized, start, end, 'end');
    resize();
    emitTitleIfChanged();
  });
  titleInput.addEventListener('input', () => {
    if (titleInput.readOnly) return;
    if (!titleComposing) normalizeTitleInput();
    resize();
    emitTitleIfChanged();
  });
  titleInput.addEventListener('keydown', event => {
    if (titleComposing || isImeComposing(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.metaKey && !event.ctrlKey && !event.altKey) {
        focusBodyStart();
      }
      return;
    }
    if (
      event.key === 'ArrowDown' &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      titleInput.selectionStart === titleInput.value.length &&
      titleInput.selectionEnd === titleInput.value.length
    ) {
      event.preventDefault();
      focusBodyStart();
    }
  });

  bodyElement.addEventListener(
    'keydown',
    event => {
      const editor = getEditor();
      if (
        event.defaultPrevented ||
        event.key !== 'ArrowUp' ||
        event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !editor?.isEditable ||
        isComposing() ||
        editor.view.composing ||
        isImeComposing(event) ||
        titleInput.hidden ||
        titleInput.readOnly ||
        isMenuOpen()
      ) {
        return;
      }
      if (
        !(event.target instanceof Node) ||
        !editor.view.dom.contains(event.target) ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const { selection, doc } = editor.state;
      const docStart = Selection.atStart(doc);
      const atVeryStart =
        (selection.empty && selection.from === docStart.from) ||
        (selection.from === 0 && docStart.from === 0 && selection.to === docStart.to);
      if (!atVeryStart) return;
      event.preventDefault();
      focus('end');
    },
    true,
  );

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => resize()).observe(rootElement);
  }

  return {
    isComposing: () => titleComposing,
    isDirty: () => titleInput.value !== baselineTitle,
    value: () => titleInput.value,
    resize,
    syncEditability,
    focus,
    reset(title, show) {
      titleComposing = false;
      const initialTitle = normalizeTitleValue(title);
      titleInput.value = initialTitle;
      baselineTitle = initialTitle;
      lastEmittedTitle = initialTitle;
      titleInput.hidden = !show;
    },
    syncBaseline() {
      baselineTitle = titleInput.value;
      lastEmittedTitle = titleInput.value;
    },
    hide() {
      titleInput.hidden = true;
    },
    setTitle(title) {
      if (titleComposing) return false;
      const next = normalizeTitleValue(title);
      if (titleInput.value !== next) {
        const focused = document.activeElement === titleInput;
        const start = titleInput.selectionStart ?? next.length;
        const end = titleInput.selectionEnd ?? next.length;
        titleInput.value = next;
        if (focused) {
          titleInput.setSelectionRange(Math.min(start, next.length), Math.min(end, next.length));
        }
        resize();
      }
      baselineTitle = next;
      lastEmittedTitle = next;
      return true;
    },
  };
}
