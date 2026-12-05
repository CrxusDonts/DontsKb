import { useNavigate } from '@tanstack/react-router';
import { ChevronRight, History } from 'lucide-react';
import { useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { authenticatedFetch } from '../auth/auth-client';
import { WorkspaceContent } from '../workspace/workspace-content';
import { AgentHistory } from './conversation/agent-history';
import { AgentHistoryDialog } from './conversation/agent-history-dialog';
import type { AgentSearch } from './conversation/conversation-location';
import { useConversationList } from './conversation/use-conversation-list';
import { Button } from './cuelark/button';
import { createPersonalAgentApi } from './personal-agent-api';
import { ScheduleDirectory } from './schedules/schedule-directory';

export function AgentSchedulePage({ search }: { search: AgentSearch }) {
  const backend = useBackendClient();
  const origin = getPlatform().apiOrigin;
  const owner = useAccountId();
  const api = useMemo(() => createPersonalAgentApi(backend, authenticatedFetch, origin), [backend, origin]);
  const navigate = useNavigate();
  const open = (next: AgentSearch) => void navigate({ to: '/agent', search: next });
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
    schedulesActive: true,
  };
  return (
    <WorkspaceContent
      contentLayout="agent"
      sidebarContext={
        <div className="flex min-h-0 flex-1 flex-col">
          <AgentHistory {...history} />
        </div>
      }
      pageTopBar={
        <header className="cuelark-agent flex h-[48px] shrink-0 items-center gap-2 border-b-[0.5px] border-kb-hairline bg-transparent px-4 text-[13px] text-kb-ink-2">
          <AgentHistoryDialog
            history={history}
            trigger={
              <Button size="icon" variant="ghost" aria-label="会话历史" className="md:hidden">
                <History aria-hidden />
              </Button>
            }
          />
          <button type="button" onClick={() => open({})} className="cursor-pointer transition-colors hover:text-kb-ink">
            Agent
          </button>
          <ChevronRight aria-hidden className="size-3 text-kb-ink-3" />
          <span className="font-semibold text-kb-ink">定时任务</span>
        </header>
      }
      editor={
        <section
          aria-label="定时任务中心"
          className="cuelark-agent min-h-0 min-w-0 flex-1 overflow-y-auto bg-transparent px-5 pb-12 text-kb-ink sm:px-10"
        >
          <div className="mx-auto w-full max-w-3xl pt-10 sm:pt-16">
            <ScheduleDirectory api={api} origin={origin} owner={owner} search={search} open={open} />
          </div>
        </section>
      }
    />
  );
}
