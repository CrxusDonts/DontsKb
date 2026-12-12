import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { placeCaretAfterFindResult, revealFindResult } from '@dontskb/editor/browser/reveal-find-result';
import { isImeComposing } from '@dontskb/editor/browser/ime';

function control<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing editor control ${selector}`);
  return element;
}

export function bindFindReplace(editor: () => Editor | undefined, editorComposing: () => boolean) {
  const panel = control<HTMLElement>('#find-replace');
  const query = control<HTMLInputElement>('#find-query');
  const replacement = control<HTMLInputElement>('#replace-text');
  const caseSensitive = control<HTMLInputElement>('#find-case');
  const results = control<HTMLOutputElement>('#find-results');
  const notice = control<HTMLElement>('#find-notice');
  const replaceCurrent = control<HTMLButtonElement>('#replace-current');
  const replaceAll = control<HTMLButtonElement>('#replace-all');
  const actions = panel.querySelectorAll<HTMLButtonElement>('[data-requires-match]');
  let composing = false;

  function activeEditor(): Editor | undefined {
    const current = editor();
    return current?.isEditable && !composing && !editorComposing() ? current : undefined;
  }

  function updateActions() {
    const deleting = replacement.value === '' && !replaceCurrent.disabled;
    panel.toggleAttribute('data-deleting', deleting);
    replaceCurrent.textContent = deleting ? '删除当前' : '替换当前';
    replaceAll.textContent = deleting ? '全部删除' : '全部替换';
  }

  function refresh() {
    const current = editor();
    if (!current || panel.hidden) return;
    const search = current.storage.findAndReplace;
    const count = search.results.length;
    results.value = count
      ? `${(search.currentIndex ?? 0) + 1} / ${count}`
      : query.value
        ? '无匹配结果'
        : '输入查找内容';
    for (const button of actions) button.disabled = count === 0;
    updateActions();
  }

  function revealCurrent(current: Editor, emphasize = false) {
    revealFindResult(current, panel, emphasize);
    refresh();
  }

  function search() {
    const current = activeEditor();
    if (!current || panel.hidden) return;
    if (current.storage.findAndReplace.searchTerm !== query.value) current.commands.setSearchTerm(query.value);
    notice.textContent = '';
    revealCurrent(current);
  }

  function open(): boolean {
    const current = activeEditor();
    if (!current) return false;
    if (panel.hidden) {
      const { from, to } = current.state.selection;
      query.value = current.state.doc.textBetween(from, to, ' ').slice(0, 200);
      replacement.value = '';
      caseSensitive.checked = current.storage.findAndReplace.caseSensitive;
      panel.hidden = false;
      search();
    }
    query.focus({ preventScroll: true });
    query.select();
    return document.activeElement === query;
  }

  function close(returnFocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    composing = false;
    const current = editor();
    if (!current || current.isDestroyed) return;
    current.commands.clearSearch();
    if (returnFocus) current.view.focus();
  }

  function editHere() {
    const current = activeEditor();
    if (current && placeCaretAfterFindResult(current)) close(true);
  }

  function navigate(direction: -1 | 1) {
    const current = activeEditor();
    if (!current || current.storage.findAndReplace.results.length === 0) return;
    if (direction === 1) current.commands.goToNextResult();
    else current.commands.goToPreviousResult();
    revealCurrent(current, true);
  }

  function replace(all: boolean) {
    const current = activeEditor();
    if (!current) return;
    const count = current.storage.findAndReplace.results.length;
    if (!count) return;
    current.commands.setReplaceTerm(replacement.value);
    const chain = current.chain().command(({ tr }) => {
      closeHistory(tr);
      return true;
    });
    if (all) chain.replaceAll().run();
    else chain.replace().run();
    current.view.dispatch(closeHistory(current.state.tr).setMeta('addToHistory', false));
    notice.textContent = `已${replacement.value === '' ? '删除' : '替换'} ${all ? count : 1} 处，可撤销`;
    revealCurrent(current, true);
  }

  document.addEventListener('keydown', event => {
    if (isImeComposing(event)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && open()) event.preventDefault();
  });
  panel.addEventListener('compositionstart', () => (composing = true));
  panel.addEventListener('compositionend', event => {
    composing = false;
    if (event.target === query) search();
  });
  panel.addEventListener('keydown', event => {
    if (isImeComposing(event) || !activeEditor()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Enter' && (event.target === query || event.target === replacement)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.metaKey || event.ctrlKey) editHere();
      else navigate(event.shiftKey ? -1 : 1);
    }
  });
  query.addEventListener('input', search);
  caseSensitive.addEventListener('change', () => {
    const current = activeEditor();
    if (!current) return;
    current.commands.setCaseSensitive(caseSensitive.checked);
    revealCurrent(current);
  });
  control('#find-edit').addEventListener('click', editHere);
  control('#find-previous').addEventListener('click', () => navigate(-1));
  control('#find-next').addEventListener('click', () => navigate(1));
  replacement.addEventListener('input', updateActions);
  replaceCurrent.addEventListener('click', () => replace(false));
  replaceAll.addEventListener('click', () => replace(true));
  control('#find-close').addEventListener('click', () => {
    if (activeEditor()) close(true);
  });
  return { open, close, refresh };
}
