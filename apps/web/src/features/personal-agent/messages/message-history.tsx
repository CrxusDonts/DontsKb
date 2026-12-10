import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import { Button } from '../cuelark/button';
import type { PersonalTask } from '../runtime/task-stream';
import { ConversationForkMenu } from './conversation-fork-menu';
import type { ExecutionApi } from './execution-item';
import { MarkdownCodeBlock } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';
import { AgentMarkdownLink, transformMaterialUrl } from './task-message-citations';

const interimMarkdownComponents = {
  a: AgentMarkdownLink,
  pre: MarkdownCodeBlock,
  blockquote: MarkdownBlockquote,
  table: MarkdownTable,
};

type Page = BackendComponents['schemas']['AgentStreamMessagePage'];
type Message = BackendComponents['schemas']['AgentStreamMessage'];

export const INTERIM_PROSE_CLASSNAME =
  'min-w-0 max-w-[70ch] break-words [overflow-wrap:anywhere] text-[13px] leading-[1.7] text-kb-ink-2 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-2 [&_h1]:mb-2 [&_h1]:text-sm [&_h1]:font-semibold [&_h1]:text-kb-ink [&_h2]:mt-3 [&_h2]:text-[13.5px] [&_h2]:font-semibold [&_h2]:text-kb-ink [&_h3]:mt-2.5 [&_h3]:text-[13px] [&_h3]:font-semibold [&_h3]:text-kb-ink [&_ul]:my-2 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_:not(pre)>code]:rounded-kb-track [&_:not(pre)>code]:bg-kb-well [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.86em] [&_a]:text-kb-amber';

export function InterimMarkdown({ text, className }: { text: string; className?: string | undefined }) {
  const rendered = useMemo(
    () =>
      Markdown({
        children: text,
        skipHtml: true,
        urlTransform: transformMaterialUrl,
        remarkPlugins: [remarkGfm, [readableParagraphs, { incremental: true }]],
        components: interimMarkdownComponents,
      }),
    [text],
  );
  return <div className={cn(INTERIM_PROSE_CLASSNAME, className)}>{rendered}</div>;
}

export function ClosedMessage({ message }: { message: Message }) {
  return (
    <div className="group/message min-w-0">
      <InterimMarkdown text={message.text} />
      {message.text.trim() && (
        <div className="flex items-center opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
          <ConversationForkMenu anchor={{ kind: 'task_message', id: message.id }} />
        </div>
      )}
    </div>
  );
}

/** Merge by stable server identity while keeping the order of the first appearance. */
export function mergeMessages(first: Message[], second: Message[]): Message[] {
  return [...new Map([...first, ...second].map(message => [message.id, message])).values()];
}

export function MessageHistory({ task, api }: { task: PersonalTask; api?: ExecutionApi | undefined }) {
  const incoming = task.messageHistory;
  const [page, setPage] = useState<Page | undefined>(incoming);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const anchor = useRef(incoming?.snapshotSequence);
  const lastSequence = useRef(incoming?.snapshotSequence);
  anchor.current = incoming?.snapshotSequence;

  useEffect(() => {
    if (lastSequence.current !== incoming?.snapshotSequence) {
      lastSequence.current = incoming?.snapshotSequence;
      request.current++;
      controller.current?.abort();
      setLoading(false);
      setError(false);
      if (incoming) {
        setPage(previous => ({ ...incoming, items: mergeMessages(incoming.items, previous?.items ?? []) }));
      }
    }
    return () => {
      request.current++;
      controller.current?.abort();
    };
  }, [incoming?.snapshotSequence]);

  async function more() {
    if (!page?.nextCursor || !api?.messagePage || loading || page.snapshotSequence !== anchor.current) return;
    const expected = page.nextCursor;
    const sequence = page.snapshotSequence;
    const current = ++request.current;
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setError(false);
    try {
      const next = await api.messagePage(task.id, expected, abort.signal);
      if (abort.signal.aborted || current !== request.current || anchor.current !== sequence) return;
      if (next.snapshotSequence !== sequence) throw Error('Message snapshot changed');
      setPage(previous =>
        previous?.snapshotSequence === sequence && previous.nextCursor === expected
          ? { ...next, items: mergeMessages(previous.items, next.items) }
          : previous,
      );
    } catch {
      if (!abort.signal.aborted && current === request.current && anchor.current === sequence) setError(true);
    } finally {
      if (!abort.signal.aborted && current === request.current && anchor.current === sequence) setLoading(false);
    }
  }

  const history = mergeMessages(page?.items ?? incoming?.items ?? [], task.closedMessages ?? []);
  const answer = task.answer;
  const visible = answer && history.at(-1)?.text === answer ? history.slice(0, -1) : history;
  if (!visible.length && !page?.nextCursor) return null;
  return (
    <section aria-label="消息历史" className="min-w-0 space-y-2.5 pb-1">
      {page?.nextCursor && api?.messagePage && (
        <Button
          loading={loading}
          aria-label={loading ? '正在加载消息…' : undefined}
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs text-kb-fg-muted hover:text-kb-fg"
          disabled={loading || page.snapshotSequence !== anchor.current}
          data-timeline-read=""
          onClick={() => void more()}
        >
          加载更多消息
        </Button>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-kb-danger">
          消息未能加载，请重试。
        </p>
      )}
      <div className="space-y-2.5">
        {visible.map(message => (
          <ClosedMessage key={message.id} message={message} />
        ))}
      </div>
    </section>
  );
}
