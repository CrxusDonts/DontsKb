import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { useEffect, useRef, useState } from 'react';
import type { PersonalTask } from '../runtime/task-stream';
import type { ExecutionApi } from './execution-item';

type Page = BackendComponents['schemas']['AgentStreamMessagePage'];
type Message = BackendComponents['schemas']['AgentStreamMessage'];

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
  const answer = task.outcome?.answer ?? task.answer;
  const visible = answer && history.at(-1)?.text === answer ? history.slice(0, -1) : history;
  if (!visible.length && !page?.nextCursor) return null;
  return (
    <section aria-label="消息历史" className="mb-3 border-b border-kb-line pb-3">
      <div className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words" tabIndex={0}>
        {visible.map(message => (
          <p key={message.id} className="my-2 leading-6">
            {message.text}
          </p>
        ))}
      </div>
      {page?.nextCursor && api?.messagePage && (
        <Button
          size="sm"
          variant="ghost"
          disabled={loading || page.snapshotSequence !== anchor.current}
          onClick={() => void more()}
        >
          {loading ? '正在加载消息…' : '加载更多消息'}
        </Button>
      )}
      {error && <p role="alert">消息未能加载，请重试。</p>}
    </section>
  );
}
