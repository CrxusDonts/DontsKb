import { Bot, Clock3, FileCode2, FilePenLine, FileText, Inbox, Layers, ListTodo } from 'lucide-react';
import { type ComponentProps, memo, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import { Message, MessageActions, MessageAvatar, MessageContent } from '../cuelark/message';
import { type ConversationMessage, type WorkRef, type WorkRefSummary, workRefKey } from '../runtime/task-stream';
import { CompactionSummaryDivider } from './compaction-summary-divider';
import { ConversationForkMenu } from './conversation-fork-menu';
import { WorkRefContext } from './inline-work-ref-chip';
import { MarkdownCodeBlock } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';
import { SentReferences } from './sent-references';
import { CopyButton } from './task-answer-actions';
import { AgentMarkdownLink, transformMaterialUrl } from './task-message-citations';

const standaloneMarkdownComponents = {
  a: AgentMarkdownLink,
  pre: MarkdownCodeBlock,
  blockquote: MarkdownBlockquote,
  table: MarkdownTable,
};
const standaloneRemarkPlugins: NonNullable<ComponentProps<typeof Markdown>['remarkPlugins']> = [
  remarkGfm,
  readableParagraphs,
];
const StandaloneAnswerMarkdown = memo(function StandaloneAnswerMarkdown({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      urlTransform={transformMaterialUrl}
      remarkPlugins={standaloneRemarkPlugins}
      components={standaloneMarkdownComponents}
    >
      {text}
    </Markdown>
  );
});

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
}: {
  message: ConversationMessage;
  referencesByKey?: ReadonlyMap<string, WorkRefSummary> | undefined;
  isLatest?: boolean | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
}) {
  const workRefContextValue = useMemo(
    () => ({
      references: referencesByKey ? [...referencesByKey.values()] : undefined,
      onOpenWorkRef,
    }),
    [referencesByKey, onOpenWorkRef],
  );

  if (message.kind === 'compaction_summary') {
    return <CompactionSummaryDivider message={message} />;
  }

  if (message.role === 'system') {
    return (
      <Message
        from="system"
        role="article"
        aria-label="定时任务已触发"
        data-standalone-message={message.id}
        data-message-kind={message.kind}
        className="mb-4 min-w-0 flex-col gap-1 rounded-kb-tile border-s-2 border-kb-amber bg-kb-well/55 px-3.5 py-2.5"
      >
        <span className="flex items-center gap-2 text-xs font-semibold text-kb-ink">
          <Clock3 aria-hidden className="size-3.5 text-kb-amber" />
          定时任务已触发
        </span>
        <MessageContent className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
          {message.content}
        </MessageContent>
        <MessageActions>
          <CopyButton text={message.content} label="复制任务目标" compact />
          <ConversationForkMenu anchor={{ kind: 'message', id: message.id }} />
        </MessageActions>
      </Message>
    );
  }

  if (message.role === 'user') {
    return (
      <Message
        from="user"
        role="article"
        data-standalone-message={message.id}
        data-message-kind={message.kind}
        className="relative mb-4 min-w-0 flex-col items-end gap-1"
      >
        <MessageContent className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
          {message.content}
        </MessageContent>
        <SentReferences references={message.sentReferences} open={onOpenWorkRef} />
        <MessageActions>
          <CopyButton text={message.content} label="复制消息" compact />
          <ConversationForkMenu anchor={{ kind: 'message', id: message.id }} />
        </MessageActions>
      </Message>
    );
  }

  const clickableRefs = message.references.filter(ref => ref.refType !== 'task' || message.references.length === 1);

  return (
    <Message
      from="assistant"
      role="article"
      data-standalone-message={message.id}
      data-message-kind={message.kind}
      className="mb-8 min-w-0"
    >
      <MessageAvatar aria-hidden className="mt-0.5 bg-kb-well text-kb-ink-2 @max-[460px]:hidden">
        <Bot />
      </MessageAvatar>
      <MessageContent>
        <div
          aria-label="Agent 回答"
          className="w-full min-w-0 break-words [overflow-wrap:anywhere] text-[15.5px] leading-[1.8] text-kb-ink sm:text-[16px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:font-semibold [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_:not(pre)>code]:rounded-kb-track [&_:not(pre)>code]:bg-kb-well [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.88em] [&_a]:text-kb-amber [&_a]:underline-offset-2"
        >
          {message.content ? (
            <WorkRefContext.Provider value={workRefContextValue}>
              <StandaloneAnswerMarkdown text={message.content} />
            </WorkRefContext.Provider>
          ) : null}
        </div>

        {clickableRefs.length > 0 && (
          <div aria-label="相关对象" className="mt-2.5 flex min-w-0 flex-wrap gap-1.5">
            {clickableRefs.map(ref => {
              const key = workRefKey(ref);
              const summary = referencesByKey?.get(key);
              const Icon = refIcon(ref);
              const title = summary?.title || fallbackRefTitle(ref);
              const versionLabel = summary?.versionLabel ?? fallbackVersionLabel(ref);
              const label = [title, versionLabel].filter(Boolean).join(' ');
              return (
                <button
                  key={key}
                  type="button"
                  data-slot="message-ref-chip"
                  onClick={() => onOpenWorkRef?.(ref)}
                  className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full border-0 bg-kb-well px-3 py-1 text-xs font-medium text-kb-ink transition-colors hover:bg-kb-well/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-10"
                >
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {message.content && (
          <MessageActions className={isLatest ? 'opacity-80' : undefined}>
            <CopyButton text={message.content} label="复制回答" />
            <ConversationForkMenu anchor={{ kind: 'message', id: message.id }} />
          </MessageActions>
        )}
      </MessageContent>
    </Message>
  );
});
