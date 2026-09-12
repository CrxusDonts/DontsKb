import { type Editor, useEditorState } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { useEffect, useRef, useState } from 'react';
import { revealDetailsAt } from './reveal-details';
export function FindReplacePanel({
  editor,
  onClose,
  isComposing,
}: {
  editor: Editor;
  onClose: () => void;
  isComposing: () => boolean;
}) {
  const [query, setQuery] = useState(() =>
    editor.state.selection.empty
      ? ''
      : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ').slice(0, 200),
  );
  const [replacement, setReplacement] = useState('');
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      results: current.storage.findAndReplace.results,
      index: current.storage.findAndReplace.currentIndex,
      caseSensitive: current.storage.findAndReplace.caseSensitive,
    }),
  });
  const revealCurrent = () => {
    const search = editor.storage.findAndReplace;
    const result = search.results[search.currentIndex ?? 0];
    if (!result) return;
    revealDetailsAt(editor, result.from);
    editor.commands.setTextSelection({ from: result.from, to: result.to });
    editor.view.dom.querySelector('.find-and-replace-result-current')?.scrollIntoView({ block: 'center' });
  };
  const search = (value: string) => {
    editor.commands.setSearchTerm(value);
    setNotice('');
    revealCurrent();
  };
  useEffect(() => {
    search(query);
    input.current?.focus();
    input.current?.select();
    return () => {
      if (!editor.isDestroyed) editor.commands.clearSearch();
    };
  }, [editor]);
  const navigate = (direction: -1 | 1) => {
    if (composing.current || isComposing()) return;
    const { results, currentIndex } = editor.storage.findAndReplace;
    if (!results.length) return;
    const next = ((currentIndex ?? 0) + direction + results.length) % results.length;
    revealDetailsAt(editor, results[next]!.from);
    if (direction > 0) editor.commands.goToNextResult();
    else editor.commands.goToPreviousResult();
    revealCurrent();
  };
  const replace = (all: boolean) => {
    if (!editor.isEditable || composing.current || isComposing() || !state.results.length) return;
    const count = all ? state.results.length : 1;
    editor.commands.setReplaceTerm(replacement);
    const chain = editor.chain().command(({ tr }) => {
      closeHistory(tr);
      return true;
    });
    if (all) chain.replaceAll().run();
    else chain.replace().run();
    editor.view.dispatch(closeHistory(editor.state.tr).setMeta('addToHistory', false));
    setNotice(`已替换 ${count} 处，可撤销`);
    revealCurrent();
  };
  const close = () => {
    onClose();
    editor.view.focus();
  };
  return (
    <section
      className="find-replace-panel"
      aria-label="文档内查找替换"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || composing.current) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          navigate(event.shiftKey ? -1 : 1);
        }
      }}
    >
      <div className="find-row">
        <label>
          查找
          <input
            ref={input}
            value={query}
            placeholder="查找当前文档"
            maxLength={500}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={event => {
              composing.current = false;
              search(event.currentTarget.value);
            }}
            onChange={event => {
              setQuery(event.target.value);
              if (!composing.current) search(event.target.value);
            }}
          />
        </label>
        <output aria-label="查找结果" aria-live="polite">
          {state.results.length
            ? `${(state.index ?? 0) + 1} / ${state.results.length}`
            : query
              ? '无匹配结果'
              : '输入查找内容'}
        </output>
        <button type="button" disabled={!state.results.length} onClick={() => navigate(-1)}>
          上一处
        </button>
        <button type="button" disabled={!state.results.length} onClick={() => navigate(1)}>
          下一处
        </button>
        <label className="find-case">
          <input
            type="checkbox"
            checked={state.caseSensitive}
            onChange={event => {
              editor.commands.setCaseSensitive(event.target.checked);
              revealCurrent();
            }}
          />
          区分大小写
        </label>
        <button type="button" aria-label="关闭查找替换" onClick={close}>
          关闭
        </button>
      </div>
      <div className="find-row">
        <label>
          替换为
          <input
            value={replacement}
            placeholder="留空则删除匹配文字"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onChange={event => setReplacement(event.target.value)}
          />
        </label>
        <button type="button" disabled={!state.results.length} onClick={() => replace(false)}>
          替换当前
        </button>
        <button type="button" disabled={!state.results.length} onClick={() => replace(true)}>
          全部替换
        </button>
        <span role="status">{notice}</span>
      </div>
    </section>
  );
}
