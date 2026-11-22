import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Input } from '@dontskb/ui/kit/input';
import { closeHistory } from '@tiptap/pm/history';
import { type Editor, useEditorState } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../ui/ime';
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
    if (composing.current || isComposing()) return;
    onClose();
    editor.view.focus();
  };
  return (
    <section
      data-find-replace
      className="find-replace-panel absolute top-3 right-4 z-30 grid box-border w-80 max-w-[calc(100%-2rem)] max-h-[min(28rem,70dvh)] gap-3 overflow-y-auto rounded-kb-card border border-kb-line dark:border-kb-line-strong bg-kb-surface p-3 font-kb-ui text-xs text-kb-fg-muted shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)] max-md:inset-x-2 max-md:top-2 max-md:w-auto max-md:max-w-none"
      aria-label="查找与替换"
      onKeyDown={event => {
        if (isImeComposing(event) || composing.current || isComposing()) return;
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
      <div className="grid grid-cols-2 items-center gap-2 [&>label]:col-span-2 [&>label]:grid [&>label]:min-w-0 [&>label]:gap-1.5 [&>output]:col-span-2">
        <label>
          查找
          <Input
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
        <Button size="sm" type="button" disabled={!state.results.length} onClick={() => navigate(-1)}>
          上一处
        </Button>
        <Button size="sm" type="button" disabled={!state.results.length} onClick={() => navigate(1)}>
          下一处
        </Button>
        <label className="!col-span-1 !flex items-center gap-1.5">
          <Checkbox
            checked={state.caseSensitive}
            onCheckedChange={checked => {
              if (composing.current || isComposing()) return;
              editor.commands.setCaseSensitive(checked === true);
              revealCurrent();
            }}
          />
          区分大小写
        </label>
        <Button size="sm" variant="ghost" type="button" aria-label="关闭查找替换" onClick={close}>
          关闭
        </Button>
      </div>
      <div className="grid grid-cols-2 items-center gap-2 [&>label]:col-span-2 [&>label]:grid [&>label]:min-w-0 [&>label]:gap-1.5 [&>span]:col-span-2">
        <label>
          替换为
          <Input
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
        <Button
          size="sm"
          variant="primary"
          type="button"
          disabled={!state.results.length}
          onClick={() => replace(false)}
        >
          替换当前
        </Button>
        <Button size="sm" type="button" disabled={!state.results.length} onClick={() => replace(true)}>
          全部替换
        </Button>
        <span role="status">{notice}</span>
      </div>
    </section>
  );
}
