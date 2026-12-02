import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '../cuelark/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../cuelark/tabs';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../app/query-keys';
import type { AgentSearch } from '../conversation/conversation-location';
import type { PersonalAgentApi } from '../personal-agent-api';
import { ScheduleReceipt } from './schedule-receipt';
import { formatScheduleDate } from './schedule-time';
import { useScheduleChange } from './use-conversation-schedules';

const pageSize = 20;
const runStatus = {
  queued: '等待执行',
  running: '运行中',
  stopping: '正在停止',
  waiting_confirmation: '等待确认',
  completed: '已完成',
  blocked: '受阻',
  cancelled: '已取消',
} satisfies Record<BackendComponents['schemas']['AgentScheduleRun']['status'], string>;

export function ScheduleDirectory({
  api,
  origin,
  owner,
  search,
  open,
}: {
  api: PersonalAgentApi;
  origin: string;
  owner: string | undefined;
  search: AgentSearch;
  open: (search: AgentSearch) => void;
}) {
  const runs = search.view === 'runs';
  const page = search.page ?? 1;
  const root = queryKeys.personalAgent.scheduleDirectory(origin, owner);
  const plans = useQuery({
    queryKey: [...root, 'plans', page],
    queryFn: ({ signal }) => api.accountSchedules(page, pageSize, signal),
    enabled: !!owner && !runs,
    refetchInterval: 15000,
  });
  const records = useQuery({
    queryKey: [...root, 'runs', search.schedule ?? null, page],
    queryFn: ({ signal }) => api.scheduleRuns(page, pageSize, search.schedule, signal),
    enabled: !!owner && runs,
    refetchInterval: 15000,
  });
  const change = useScheduleChange(api, origin, owner);
  const current = runs ? records : plans;
  const pages = Math.max(1, Math.ceil((current.data?.total ?? 0) / pageSize));
  const openPage = (next: number) => open({ ...search, page: next });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <h1 className="m-0 text-3xl font-semibold tracking-tight">定时任务</h1>
      <Tabs
        className="mt-5 mb-4"
        value={runs ? 'runs' : 'schedules'}
        onValueChange={value => open({ view: value === 'runs' ? 'runs' : 'schedules' })}
      >
        <TabsList variant="segmented" aria-label="定时任务视图">
          <TabsTrigger value="schedules">任务计划</TabsTrigger>
          <TabsTrigger value="runs">运行记录</TabsTrigger>
        </TabsList>
        <TabsContent value={runs ? 'runs' : 'schedules'}>
          {runs && search.schedule && (
            <div className="mb-3 flex items-center gap-2 text-sm text-kb-fg-muted">
              仅显示此任务的运行记录{' '}
              <Button size="sm" variant="ghost" onClick={() => open({ view: 'runs' })}>
                查看全部
              </Button>
            </div>
          )}
          {current.isError ? (
            <div role="alert" className="text-sm text-kb-danger">
              暂时无法读取{runs ? '运行记录' : '任务计划'}。
              <Button size="sm" variant="ghost" onClick={() => void current.refetch()}>
                重试
              </Button>
            </div>
          ) : current.isPending ? (
            <p role="status" className="text-sm text-kb-fg-muted">
              正在读取…
            </p>
          ) : (
            !current.data.items.length && (
              <p className="my-8 text-sm text-kb-fg-muted">
                {page > 1
                  ? '本页没有记录。'
                  : runs
                    ? '尚无运行记录。'
                    : '还没有定时任务。可以在对话中告诉 Agent 要做什么，以及何时执行。'}
              </p>
            )
          )}
          {!runs &&
            plans.data?.items.map(plan => (
              <ScheduleReceipt
                key={plan.id}
                schedule={plan}
                change={(id, body) => change(plan.conversationId, id, body)}
              >
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => open({ view: 'runs', schedule: plan.id })}>
                    查看运行记录
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-w-0 max-w-full"
                    onClick={() => open({ c: plan.conversationId, task: plan.createdByTaskId })}
                  >
                    <span className="truncate">原会话 · {plan.conversationTitle}</span>
                  </Button>
                </div>
              </ScheduleReceipt>
            ))}
          {runs &&
            records.data?.items.map(run => (
              <article
                key={run.taskId}
                aria-label={run.instruction}
                className="mb-2 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="m-0 text-[15px] font-semibold">{run.instruction}</h2>
                  <span className="shrink-0 rounded-kb-menu-item bg-kb-subtle px-2 py-1 text-xs">
                    {runStatus[run.status]}
                  </span>
                </div>
                <time dateTime={run.scheduledFor} className="mt-1 block text-xs text-kb-fg-muted">
                  {formatScheduleDate(run.scheduledFor, zone)} · {zone}
                </time>
                {run.resultSummary && (
                  <p className="my-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{run.resultSummary}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => open({ c: run.conversationId, task: run.taskId })}
                  >
                    定位本次运行
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-w-0 max-w-full"
                    onClick={() => open({ c: run.conversationId, task: run.createdByTaskId })}
                  >
                    <span className="truncate">原会话 · {run.conversationTitle}</span>
                  </Button>
                </div>
              </article>
            ))}
          {current.data && (page > 1 || pages > 1) && (
            <nav aria-label="分页" className="mt-6 flex items-center justify-end gap-3 text-xs text-kb-fg-muted">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => openPage(page - 1)}>
                上一页
              </Button>
              <span>
                {page} / {pages}
              </span>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => openPage(page + 1)}>
                下一页
              </Button>
            </nav>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
