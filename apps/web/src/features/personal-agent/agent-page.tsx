import { IconButton } from '@dontskb/ui/kit/button';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useNavigate } from '@tanstack/react-router';
import { Info } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { WorkspaceShell } from '../workspace/workspace-shell';
import { AgentHistory } from './conversation/agent-history';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { type ConversationAttention, conversationAttention } from './conversation/conversation-attention';
import type { AgentSearch } from './conversation/conversation-location';
import { usePersonalAgent } from './runtime/use-personal-agent';

const AgentConversation = lazy(() =>
  import('./conversation/agent-conversation').then(module => ({ default: module.AgentConversation })),
);

export default function AgentPage({ c, task, proposal }: AgentSearch) {
  const [locationRequest, setLocationRequest] = useState(0);
  const navigate = useNavigate();
  const agent = usePersonalAgent(c, id => void navigate({ to: '/agent', search: { c: id } }));
  useEffect(() => {
    if (!c && agent.conversationId) void navigate({ to: '/agent', search: { c: agent.conversationId }, replace: true });
  }, [c, agent.conversationId, navigate]);
  const tasks = agent.snapshot?.tasks ?? [];
  const usage = tasks.reduce(
    (sum, task) => ({
      models: sum.models + task.modelRequests,
      tools: sum.tools + task.toolCalls,
      millis: sum.millis + task.activeMillis,
    }),
    { models: 0, tools: 0, millis: 0 },
  );
  const seconds = Math.floor(usage.millis / 1000);
  const duration = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const history = (closeSidebar: () => void) => (
    <AgentHistory
      scope={agent.approvalScope}
      conversations={(agent.list.data ?? []).map(item =>
        item.id === agent.snapshot?.conversation.id ? { ...item, attention: conversationAttention(tasks) } : item,
      )}
      selectedId={agent.conversationId}
      onSelect={id => {
        closeSidebar();
        agent.select(id);
      }}
      onLocate={(id: string, target: ConversationAttention) => {
        closeSidebar();
        setLocationRequest(value => value + 1);
        void navigate({
          to: '/agent',
          search: { c: id, task: target.taskId, ...(target.proposalId ? { proposal: target.proposalId } : {}) },
        });
      }}
      onCreate={() => {
        closeSidebar();
        void agent.create();
      }}
      busy={agent.busy}
      loading={agent.list.isPending}
      error={agent.list.isError}
      retry={() => void agent.list.refetch()}
    />
  );
  return (
    <WorkspaceShell
      contentLayout="agent"
      sidebarContext={history}
      pageTopBar={
        <TooltipProvider>
          <header className="flex h-[46px] shrink-0 items-center gap-2 border-b border-kb-line px-4">
            <h1 className="min-w-0 flex-1 truncate text-[13px] font-semibold">
              {agent.snapshot?.conversation.title ?? 'Agent'}
            </h1>
            <Popover>
              <Tooltip content="会话用量">
                <PopoverTrigger asChild>
                  <IconButton label="会话用量" icon={<Info aria-hidden />} />
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent align="end" className="w-56 text-xs">
                <p>模型请求 {usage.models} 次</p>
                <p>工具调用 {usage.tools} 次</p>
                <p>用时 {duration}</p>
              </PopoverContent>
            </Popover>
          </header>
        </TooltipProvider>
      }
      editor={
        <section className="flex min-h-0 flex-1 flex-col" aria-label="Agent 完整页">
          <div className="mx-auto flex min-h-0 w-full max-w-[680px] flex-1 flex-col">
            <Suspense fallback={<AgentRouteLoading />}>
              <AgentConversation
                agent={agent}
                focusTarget={
                  c && task
                    ? {
                        conversationId: c,
                        taskId: task,
                        proposalId: proposal,
                        requestKey: JSON.stringify([c, task, proposal, locationRequest]),
                      }
                    : undefined
                }
                onClearFocus={() =>
                  void navigate({ to: '/agent', search: agent.conversationId ? { c: agent.conversationId } : {} })
                }
              />
            </Suspense>
          </div>
        </section>
      }
    />
  );
}
