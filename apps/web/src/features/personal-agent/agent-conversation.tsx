import { Button } from '@dontskb/ui/kit/button';
import { ArrowDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { createCaptureApi } from '../captures/capture-api';
import { AgentComposer } from './composer/agent-composer';
import { TaskRow } from './messages/task-row';
import type { usePersonalAgent } from './use-personal-agent';

export interface AgentSelection {
  id: string;
  text: string;
  from: number;
  to: number;
}
export interface AgentConversationProps {
  agent: ReturnType<typeof usePersonalAgent>;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  currentCapture?: { id: string; title: string; revision: number } | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  selection?: AgentSelection | undefined;
  onSelectionConsumed?: (() => void) | undefined;
}
export function AgentConversation({
  agent,
  currentDocument,
  currentCapture,
  beforeConfirm,
  selection,
  onSelectionConsumed,
}: AgentConversationProps) {
  const backend = useBackendClient();
  const searchCaptures = useMemo(() => {
    const api = createCaptureApi(backend);
    return async (query: string) => {
      const page = await api.list({ query, limit: 20, trashed: false });
      return page.items.map(item => ({
        id: item.id,
        title: item.userTitle?.trim() || item.displayTitle,
        snippet: item.rawText.slice(0, 120),
      }));
    };
  }, [backend]);
  const tasks = agent.snapshot?.tasks ?? [];
  const available = agent.models.data?.some(model => model.available) ?? false;
  const currentTask =
    tasks.find(task => task.status === 'running' || task.status === 'stopping') ??
    tasks.find(task => task.status === 'waiting_confirmation');
  const running = tasks.some(task => ['running', 'stopping', 'queued', 'waiting_confirmation'].includes(task.status));
  const [starter, setStarter] = useState<{
    id: string;
    text: string;
    selection?: boolean;
    append?: boolean;
    document?: { id: string; title: string } | undefined;
    conversationId: string;
  }>();
  const selectionHandled = useRef<string | undefined>(undefined);
  const selectionSource = useRef<{ id: string; document: AgentConversationProps['currentDocument'] } | undefined>(
    undefined,
  );
  const creating = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const returning = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    follow.current = true;
    setAway(false);
    returning.current = false;
    scroll.current?.scrollTo?.({ top: scroll.current.scrollHeight });
  }, [agent.conversationId]);
  useEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [agent.snapshot]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    // Capture the source before session restoration or conversation creation can yield to navigation.
    if (selection && selectionSource.current?.id !== selection.id) {
      selectionSource.current = { id: selection.id, document: currentDocument };
    }
    if (
      !agent.owner ||
      !agent.selectionReady ||
      !selection ||
      selectionHandled.current === selection.id ||
      creating.current
    )
      return;
    if (agent.conversationId) {
      selectionHandled.current = selection.id;
      setStarter({
        id: selection.id,
        text: selection.text,
        selection: true,
        document: selectionSource.current?.document,
        conversationId: agent.conversationId,
      });
    } else {
      creating.current = true;
      void agent.create().finally(() => {
        creating.current = false;
      });
    }
  }, [selection?.id, agent.conversationId, agent.selectionReady, agent.owner]);
  async function suggest(text: string) {
    const id = agent.conversationId ?? (await agent.create());
    if (id) setStarter({ id: crypto.randomUUID(), conversationId: id, text });
  }
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-kb-surface text-kb-fg [html[data-platform=mobile]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg]:shrink-0 [&_svg]:size-4">
      {agent.error && (
        <div role="alert" className="flex items-center gap-2 border-b border-kb-line p-3 text-xs">
          <span className="flex-1">{agent.error}</span>
          <Button size="sm" onClick={agent.retry}>
            重新同步
          </Button>
        </div>
      )}
      {!available && !agent.models.isPending && (
        <div role="status" className="border-b border-kb-line p-3 text-xs text-kb-fg-muted">
          模型尚未就绪，输入会保留在本机。
          <Button size="sm" variant="ghost" asChild>
            <a href="/settings?section=models&returnTo=/agent">配置模型服务</a>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void agent.models.refetch()}>
            重新检查模型
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll}
          role="log"
          aria-label="Agent 对话"
          className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
          onWheel={() => {
            returning.current = false;
          }}
          onTouchStart={() => {
            returning.current = false;
          }}
          onKeyDown={e => {
            if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) returning.current = false;
          }}
          onScroll={e => {
            const el = e.currentTarget;
            if (returning.current && el.scrollHeight - el.scrollTop - el.clientHeight >= 48) return;
            returning.current = false;
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            setAway(!follow.current);
          }}
        >
          <div ref={content}>
            {tasks.length ? (
              tasks.map(task => (
                <TaskRow
                  key={task.id}
                  task={task}
                  busy={agent.busy}
                  cancel={agent.cancel}
                  action={agent.taskAction}
                  material={agent.material}
                  pendingEdit={agent.pendingEdit}
                  proposalApi={agent.proposalApi}
                  approvalScope={agent.approvalScope}
                  refreshAfterWrite={agent.refreshAfterWrite}
                  beforeConfirm={beforeConfirm}
                  onAdjust={text => {
                    if (agent.conversationId)
                      setStarter({ id: crypto.randomUUID(), conversationId: agent.conversationId, text, append: true });
                  }}
                />
              ))
            ) : (
              <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
                <h2 className="text-lg font-semibold">今天想完成什么？</h2>
                <p className="text-sm text-kb-fg-muted">描述你的问题或想做的事。</p>
                <div className="flex flex-wrap justify-center gap-2" aria-label="开始一个任务">
                  {(currentDocument
                    ? ['总结这个页面', '检查这篇文章的错别字', '整理这篇文章的要点']
                    : ['解释一个概念', '帮我整理收集箱里的卡片', '查找知识库中的资料']
                  ).map(text => (
                    <Button
                      key={text}
                      variant="secondary"
                      size="sm"
                      disabled={agent.busy}
                      onClick={() => void suggest(text)}
                    >
                      {text}
                    </Button>
                  ))}
                </div>
                {!agent.conversationId && (
                  <Button disabled={agent.busy} onClick={() => void agent.create()}>
                    新对话
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        {away && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
            <Button
              size="sm"
              variant="secondary"
              className="pointer-events-auto shadow-kb-card"
              onClick={() => {
                follow.current = true;
                returning.current = true;
                setAway(false);
                scroll.current?.scrollTo({
                  top: scroll.current.scrollHeight,
                  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                });
              }}
            >
              <ArrowDown aria-hidden />
              回到最新
            </Button>
          </div>
        )}
      </div>
      {agent.owner && agent.conversationId && (
        <AgentComposer
          key={`${agent.owner}:${agent.conversationId}`}
          scope={JSON.stringify([agent.origin, agent.owner, agent.conversationId])}
          running={running}
          available={available && !!agent.snapshot}
          busy={agent.busy}
          onSend={agent.send}
          activeTask={currentTask}
          modelName={agent.models.data?.find(model => model.available)?.name}
          starter={starter?.conversationId === agent.conversationId ? starter : undefined}
          onStarterConsumed={() => {
            if (starter?.selection) onSelectionConsumed?.();
            setStarter(undefined);
          }}
          onStop={currentTask?.status === 'running' ? () => void agent.cancel(currentTask.id) : undefined}
          onSearch={agent.searchContext}
          onSearchCaptures={searchCaptures}
          currentDocument={currentDocument}
          currentCapture={currentCapture}
        />
      )}
    </div>
  );
}
