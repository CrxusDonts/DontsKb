import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Check, Copy, FileCode2, FilePenLine, FileText, Inbox, Layers, ListTodo } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import { type ConversationMessage, type WorkRef, type WorkRefSummary, workRefKey } from '../runtime/task-stream';

function CopyButton({ text, label, compact = false }: { text: string; label: string; compact?: boolean | undefined }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        className={compact ? 'h-6 px-1.5 text-[11px] text-kb-fg-muted hover:text-kb-fg' : undefined}
        onClick={() => {
          if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
          }
          void navigator.clipboard
            ?.writeText(text)
            .then(() => {
              setState('copied');
              timer.current = setTimeout(() => {
                setState('idle');
                timer.current = null;
              }, 2000);
            })
            .catch(() => setState('error'));
        }}
      >
        {state === 'copied' ? (
          <Check aria-hidden className="text-kb-success motion-safe:animate-[kb-check-pop_180ms_var(--kb-ease-out)]" />
        ) : (
          <Copy aria-hidden />
        )}
        {label}
      </Button>
      <span
        role="status"
        className={cn(
          'text-xs',
          state === 'copied'
            ? 'text-kb-success motion-safe:animate-[kb-content-enter_140ms_var(--kb-ease-out)]'
            : 'text-kb-danger',
        )}
      >
        {state === 'copied' ? '已复制' : state === 'error' ? '复制失败，请重试' : ''}
      </span>
    </>
  );
}

function refIcon(ref: WorkRef) {
  switch (ref.refType) {
    case 'output':
      return Layers;
    case 'document':
      return FileText;
    case 'capture':
      return Inbox;
    case 'proposal':
      return FilePenLine;
    case 'task':
      return ListTodo;
    case 'material':
      return FileCode2;
  }
}

function fallbackRefTitle(ref: WorkRef): string {
  switch (ref.refType) {
    case 'output':
      return ref.relativePath?.split('/').pop() || '产物';
    case 'document':
      return '文章';
    case 'capture':
      return '收集卡片';
    case 'material':
      return '参考材料';
    case 'proposal':
      return '变更提案';
    case 'task':
      return '关联任务';
  }
}

function fallbackVersionLabel(ref: WorkRef): string | null {
  switch (ref.refType) {
    case 'output':
      return `v${ref.version}`;
    case 'document':
    case 'capture':
      return ref.revision > 0 ? `r${ref.revision}` : null;
    case 'task':
      return `r${ref.goalRevision}`;
    default:
      return null;
  }
}

export const StandaloneMessageRow = memo(function StandaloneMessageRow({
  message,
  referencesByKey,
  isLatest = false,
  onOpenWorkRef,
  onSelectTargetRef,
}: {
  message: ConversationMessage;
  referencesByKey?: ReadonlyMap<string, WorkRefSummary> | undefined;
  isLatest?: boolean | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
  onSelectTargetRef?: ((ref: WorkRef, meta: { title: string; versionLabel?: string | null }) => void) | undefined;
}) {
  const renderedMarkdown = useMemo(() => {
    if (message.role !== 'assistant' || !message.content) return null;
    return Markdown({
      children: message.content,
      skipHtml: true,
      remarkPlugins: [remarkGfm, readableParagraphs],
    });
  }, [message.role, message.content]);

  if (message.role === 'user') {
    return (
      <article
        data-standalone-message={message.id}
        data-message-kind={message.kind}
        className="group relative mb-4 flex min-w-0 flex-col items-end"
      >
        <p className="m-0 max-w-[82%] whitespace-pre-wrap break-words rounded-[20px] bg-kb-subtle px-4 py-2.5 text-[14.5px] leading-[1.65] text-kb-fg">
          {message.content}
        </p>
        <div className="pointer-events-none absolute right-0 top-full z-10 flex items-center gap-0.5 pt-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 pointer-coarse:static pointer-coarse:pointer-events-auto pointer-coarse:mt-1 pointer-coarse:opacity-100">
          <CopyButton text={message.content} label="复制消息" compact />
        </div>
      </article>
    );
  }

  const isClarification = message.kind === 'clarification';
  const clickableRefs = message.references.filter(ref => ref.refType !== 'task' || message.references.length === 1);

  return (
    <article data-standalone-message={message.id} data-message-kind={message.kind} className="group mb-8 min-w-0">
      <div
        aria-label={isClarification ? 'Agent 澄清提问' : 'Agent 回答'}
        className="min-w-0 max-w-[70ch] break-words text-[15px] leading-[1.78] sm:text-[15.5px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:font-semibold [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-line [&_blockquote]:pl-4 [&_blockquote]:text-kb-fg-muted [&_:not(pre)>code]:rounded-[5px] [&_:not(pre)>code]:bg-kb-subtle [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.88em] [&_a]:text-kb-accent [&_a]:underline-offset-2"
      >
        {renderedMarkdown}
      </div>

      {clickableRefs.length > 0 && (
        <div aria-label="相关对象" className="mt-2.5 flex flex-wrap gap-1.5">
          {clickableRefs.map(ref => {
            const key = workRefKey(ref);
            const summary = referencesByKey?.get(key);
            const Icon = refIcon(ref);
            const title = summary?.title || fallbackRefTitle(ref);
            const versionLabel = summary?.versionLabel ?? fallbackVersionLabel(ref);
            const canSelect =
              isClarification && onSelectTargetRef && (ref.refType === 'output' || ref.refType === 'document');
            const label = canSelect
              ? `修改《${title}》${versionLabel ?? ''}`
              : [title, versionLabel].filter(Boolean).join(' ');
            return (
              <button
                key={key}
                type="button"
                data-slot="message-ref-chip"
                onClick={() => {
                  if (canSelect) {
                    onSelectTargetRef(ref, { title, versionLabel });
                  } else {
                    onOpenWorkRef?.(ref);
                  }
                }}
                className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 bg-kb-subtle px-2.5 py-1 text-xs font-medium text-kb-fg transition-colors hover:bg-kb-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-10"
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {message.content && (
        <div
          className={cn(
            'mt-1.5 flex flex-wrap items-center gap-1 transition-opacity focus-within:opacity-100 pointer-coarse:opacity-100',
            isLatest ? 'opacity-60 hover:opacity-100 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          <CopyButton text={message.content} label="复制回答" />
        </div>
      )}
    </article>
  );
});
