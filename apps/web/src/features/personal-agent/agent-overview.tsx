import { Button } from './cuelark/button';
import { Card, CardHeader, CardTitle, CardContent } from './cuelark/card';
import { useNavigate } from '@tanstack/react-router';
import { CalendarClock, ChevronRight, History, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { authenticatedFetch } from '../auth/auth-client';
import { WorkspaceShell } from '../workspace/workspace-shell';
import { AgentHistory } from './conversation/agent-history';
import { AgentHistoryDialog } from './conversation/agent-history-dialog';
import type { AgentSearch } from './conversation/conversation-location';
import { useConversationList } from './conversation/use-conversation-list';
import { createPersonalAgentApi } from './personal-agent-api';
import { ScheduleDirectory } from './schedules/schedule-directory';

export function AgentOverview({ search }: { search: AgentSearch }) {
  const backend = useBackendClient();
  const origin = getPlatform().apiOrigin;
  const owner = useAccountId();
  const api = useMemo(() => createPersonalAgentApi(backend, authenticatedFetch, origin), [backend, origin]);
  const navigate = useNavigate();
  const open = (next: AgentSearch) => void navigate({ to: '/agent', search: next });
  const directory = search.view === 'schedules' || search.view === 'runs';
  const list = useConversationList(api, origin, owner);
  const history = {
    scope: JSON.stringify([origin, owner]),
    selectedId: null,
    conversations: list.data ?? [],
    loading: list.isPending,
    error: list.isError,
    retry: () => void list.refetch(),
    onCreate: () => open({ view: 'new' }),
    onSelect: (c: string) => open({ c }),
    onLocate: (c: string, target: { taskId: string; proposalId: string | null }) =>
      open({ c, task: target.taskId, ...(target.proposalId ? { proposal: target.proposalId } : {}) }),
    onSchedules: () => open({ view: 'schedules' }),
    schedulesActive: directory,
  };
  const recent = [...history.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  return (
    <WorkspaceShell
      contentLayout="agent"
      sidebarContext={
        <div className="hidden min-h-0 flex-1 flex-col md:flex">
          <AgentHistory {...history} />
        </div>
      }
      pageTopBar={
        <header className="cuelark-agent flex h-11 shrink-0 items-center gap-2 border-b border-kb-line/70 bg-kb-paper px-4 text-[13px] text-kb-fg-muted">
          <AgentHistoryDialog
            history={history}
            trigger={
              <Button size="icon" variant="ghost" aria-label="会话历史" className="md:hidden">
                <History aria-hidden />
              </Button>
            }
          />
          {directory ? (
            <>
              <button type="button" onClick={() => open({})} className="cursor-pointer hover:text-kb-fg">
                Agent
              </button>
              <ChevronRight aria-hidden className="size-3" />
              定时任务
            </>
          ) : (
            'Agent'
          )}
        </header>
      }
      editor={
        <section
          aria-label={directory ? '定时任务中心' : 'Agent 首页'}
          className="cuelark-agent min-h-0 min-w-0 flex-1 overflow-y-auto bg-background px-5 pb-12 text-kb-fg sm:px-10"
        >
          <div className="mx-auto w-full max-w-3xl pt-10 sm:pt-16">
            {directory ? (
              <ScheduleDirectory api={api} origin={origin} owner={owner} search={search} open={open} />
            ) : (
              <>
                <h1 className="m-0 text-3xl font-semibold tracking-tight">Agent 首页</h1>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Button variant="primary" onClick={history.onCreate}>
                    <Plus aria-hidden className="size-4" />
                    开始新对话
                  </Button>
                  <Button variant="secondary" onClick={history.onSchedules}>
                    <CalendarClock aria-hidden className="size-4" />
                    查看定时任务
                  </Button>
                </div>
                <Card className="mt-8">
                  <CardHeader>
                    <CardTitle asChild>
                      <h2>最近会话</h2>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-0">
                    {recent.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => open({ c: item.id })}
                        className="flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 border-b border-kb-line/70 bg-transparent py-2 text-left text-sm hover:text-kb-accent"
                      >
                        <span className="min-w-0 flex-1 truncate">{item.title}</span>
                        <time dateTime={item.updatedAt} className="text-xs tabular-nums text-kb-fg-muted">
                          {new Date(item.updatedAt).toLocaleDateString('zh-CN')}
                        </time>
                        <ChevronRight aria-hidden className="size-3.5 text-kb-fg-muted" />
                      </button>
                    ))}
                    {!recent.length && (
                      <p role="status" className="text-sm text-kb-fg-muted">
                        {list.isPending ? '正在读取最近会话…' : list.isError ? '会话暂时无法读取。' : '还没有会话。'}
                      </p>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </section>
      }
    />
  );
}
