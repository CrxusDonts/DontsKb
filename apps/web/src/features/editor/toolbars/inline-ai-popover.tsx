import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import type { Editor } from '@tiptap/react';
import {
  ArrowUp,
  Expand,
  Languages,
  ListChecks,
  MessageSquarePlus,
  Minimize2,
  Sparkles,
  Wand2,
  Workflow,
} from 'lucide-react';
import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { type AskAgentAction, AskAgentContext } from '../selection/ask-agent-context';

export interface InlineAiIntent {
  id: string;
  label: string;
  prompt: string;
}

export const INLINE_AI_INTENTS: readonly InlineAiIntent[] = [
  {
    id: 'polish',
    label: '润色表达',
    prompt: '请润色这段表达，使其更清晰自然流畅，保持原意不变。',
  },
  {
    id: 'shorten',
    label: '精简缩写',
    prompt: '请精简这段内容，去掉冗余表述，保留核心信息。',
  },
  {
    id: 'expand',
    label: '扩写补充',
    prompt: '请扩写补充这段内容，丰富细节与论证，保持原有风格。',
  },
  {
    id: 'summarize',
    label: '提炼要点',
    prompt: '请将这段内容提炼为简洁清晰的要点列表。',
  },
  {
    id: 'translate',
    label: '翻译为英文/中文',
    prompt: '请识别这段文字的语言：若为中文则翻译为地道英文，若为英文或其他语言则翻译为流畅中文。',
  },
  {
    id: 'visualize',
    label: '转为表格或流程图',
    prompt: '请根据这段内容的结构，将其整理为清晰的 Markdown 表格或 Mermaid 流程图。',
  },
] as const;

const intentIcons: Record<string, typeof Wand2> = {
  polish: Wand2,
  shorten: Minimize2,
  expand: Expand,
  summarize: ListChecks,
  translate: Languages,
  visualize: Workflow,
};

export interface InlineAiPopoverProps {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
  isComposing?: () => boolean;
  onAskAgent?: AskAgentAction['askAgent'] | undefined;
}

type SelectionBookmark = ReturnType<Editor['state']['selection']['getBookmark']>;

interface SelectionSnapshot {
  text: string;
  from: number;
  to: number;
}

function captureSelection(editor: Editor): SelectionSnapshot | null {
  const { from, to } = editor.state.selection;
  if (from >= to) return null;
  const text = editor.state.doc.textBetween(from, to, '\n');
  if (!text.trim()) return null;
  return { text, from, to };
}

export function InlineAiPopover({
  editor,
  open,
  onOpenChange,
  children,
  isComposing = () => false,
  onAskAgent,
}: InlineAiPopoverProps) {
  const agent = useContext(AskAgentContext);
  const askAgent = onAskAgent ?? agent?.askAgent;
  const inputComposing = useRef(false);
  const composing = () => inputComposing.current || isComposing();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bookmarkRef = useRef<SelectionBookmark | null>(null);
  const snapshotRef = useRef<SelectionSnapshot | null>(null);
  const [prompt, setPrompt] = useState('');

  useLayoutEffect(() => {
    if (!open) return undefined;

    bookmarkRef.current = editor.state.selection.getBookmark();
    snapshotRef.current = captureSelection(editor);
    setPrompt('');
    inputRef.current?.focus();

    const mapBookmark = ({ transaction }: { transaction: Editor['state']['tr'] }) => {
      if (bookmarkRef.current !== null) {
        bookmarkRef.current = bookmarkRef.current.map(transaction.mapping);
      }
    };
    editor.on('transaction', mapBookmark);
    return () => {
      editor.off('transaction', mapBookmark);
    };
  }, [editor, open]);

  const resolveSnapshot = (): SelectionSnapshot | null => {
    const bookmark = bookmarkRef.current;
    if (bookmark !== null) {
      try {
        const selection = bookmark.resolve(editor.state.doc);
        if (selection.from < selection.to) {
          const text = editor.state.doc.textBetween(selection.from, selection.to, '\n');
          if (text.trim()) {
            return { text, from: selection.from, to: selection.to };
          }
        }
      } catch {
        /* Fallback to captured snapshot below. */
      }
    }
    return captureSelection(editor) ?? snapshotRef.current;
  };

  const restoreSelectionAndFocus = () => {
    const bookmark = bookmarkRef.current;
    if (bookmark !== null) {
      try {
        const selection = bookmark.resolve(editor.state.doc);
        editor.view.dispatch(editor.state.tr.setSelection(selection));
      } catch {
        /* Ignore stale selection bookmark on close. */
      }
    }
    if (!editor.isDestroyed && !isComposing()) {
      editor.view.focus();
    }
  };

  const closeAndFocus = () => {
    if (composing()) return;
    restoreSelectionAndFocus();
    onOpenChange(false);
  };

  const dispatchPrompt = (nextPrompt: string | undefined, autoSend: boolean) => {
    if (composing() || !askAgent) return;
    const snapshot = resolveSnapshot();
    if (!snapshot) {
      closeAndFocus();
      return;
    }
    askAgent({
      text: snapshot.text,
      from: snapshot.from,
      to: snapshot.to,
      ...(nextPrompt !== undefined ? { prompt: nextPrompt } : {}),
      autoSend,
    });
    setPrompt('');
    onOpenChange(false);
  };

  const handleSubmit = () => {
    if (composing()) return;
    const trimmed = prompt.trim();
    if (!trimmed) return;
    dispatchPrompt(trimmed, true);
  };

  const focusItem = (index: number) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-inline-ai-item]') ?? []);
    if (!items.length) return;
    const target = items[((index % items.length) + items.length) % items.length];
    target?.focus();
  };

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (!composing()) onOpenChange(next);
      }}
    >
      {children ? <PopoverTrigger asChild>{children}</PopoverTrigger> : null}
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        aria-label="就地 AI 快捷动作"
        className="w-72 p-2"
        onOpenAutoFocus={event => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event) || composing()) {
            event.preventDefault();
            return;
          }
          event.preventDefault();
          closeAndFocus();
        }}
        onKeyDownCapture={event => {
          if (isImeComposing(event) || composing()) event.stopPropagation();
        }}
      >
        <form
          className="flex items-center gap-1.5 pb-1.5"
          onSubmit={event => {
            event.preventDefault();
            handleSubmit();
          }}
        >
          <div className="relative flex min-w-0 flex-1 items-center">
            <Sparkles aria-hidden className="pointer-events-none absolute left-2.5 size-3.5 text-kb-primary" />
            <Input
              ref={inputRef}
              type="text"
              aria-label="向 AI 输入处理指令"
              placeholder="告诉 AI 如何处理选中内容…"
              value={prompt}
              maxLength={2000}
              className="h-8 pl-8 pr-2 text-xs"
              onCompositionStart={() => {
                inputComposing.current = true;
              }}
              onCompositionEnd={() => {
                inputComposing.current = false;
              }}
              onChange={event => setPrompt(event.currentTarget.value)}
              onKeyDown={event => {
                if (isImeComposing(event) || composing()) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleSubmit();
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  focusItem(0);
                }
              }}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant={prompt.trim() ? 'primary' : 'ghost'}
            aria-label="发送 AI 指令"
            disabled={!prompt.trim() || !askAgent}
            className="size-8 shrink-0 rounded-lg p-0"
          >
            <ArrowUp aria-hidden className="size-3.5" />
          </Button>
        </form>
        <div
          ref={listRef}
          role="menu"
          aria-label="快捷 AI 意图"
          className="flex flex-col gap-0.5 border-t border-kb-line/70 pt-1.5"
          onKeyDown={event => {
            if (isImeComposing(event) || composing()) return;
            const items = Array.from(
              listRef.current?.querySelectorAll<HTMLButtonElement>('[data-inline-ai-item]') ?? [],
            );
            const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              focusItem(currentIndex < 0 ? 0 : currentIndex + 1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              if (currentIndex <= 0) {
                inputRef.current?.focus();
              } else {
                focusItem(currentIndex - 1);
              }
            }
          }}
        >
          {INLINE_AI_INTENTS.map(intent => {
            const Icon = intentIcons[intent.id] ?? Sparkles;
            return (
              <button
                key={intent.id}
                type="button"
                role="menuitem"
                data-inline-ai-item=""
                disabled={!askAgent}
                className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-kb-fg transition-colors hover:bg-kb-tint hover:text-kb-tint-fg focus-visible:bg-kb-tint focus-visible:text-kb-tint-fg focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11"
                onClick={() => dispatchPrompt(intent.prompt, true)}
              >
                <Icon aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
                <span className="min-w-0 flex-1 truncate">{intent.label}</span>
              </button>
            );
          })}
          <div className="my-1 h-px bg-kb-line/70" role="separator" />
          <button
            type="button"
            role="menuitem"
            data-inline-ai-item=""
            disabled={!askAgent}
            className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-xs text-kb-fg-muted transition-colors hover:bg-kb-subtle hover:text-kb-fg focus-visible:bg-kb-subtle focus-visible:text-kb-fg focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11"
            onClick={() => dispatchPrompt(undefined, false)}
          >
            <MessageSquarePlus aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">在右侧对话自由提问</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
