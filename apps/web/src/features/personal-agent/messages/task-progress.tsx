import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@dontskb/ui/kit/sheet';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowRight, ArrowUp } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChainOfThought, ChainOfThoughtStep } from '../cuelark/chain-of-thought';
import { Plan } from '../cuelark/plan';
import { Reasoning } from '../cuelark/reasoning';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, type ExecutionItem, ExecutionItemView, executionStatusLabels } from './execution-item';
import { resolveToolIcon } from './execution-semantics';
import { MessageHistory } from './message-history';
import { deliveryStatusLabels } from './task-banner';

const tools: Record<string, string> = {
  prepare_document_artifact: '生成图表作品',
  revise_document_artifact: '修订图表作品',
  inspect_document_artifact: '检查图表作品',
  discard_document_artifact: '放弃图表作品',
  read_block_source: '读取图表源码',
  search_references: '检索会话引用',
  open_reference: '打开引用对象',
  read_execution_result: '读取执行结果',
  execute: '运行代码',
  read_file: '读取代码文件',
  write_file: '编写代码文件',
  edit_file: '修改代码文件',
  list_files: '查看工作区',
  glob_files: '查找工作区文件',
  grep_files: '检索工作区内容',
  sync_materials_to_sandbox: '同步材料到沙箱',
  publish_workspace_output: '发布工作区产物',
  inspect_sandbox_image: '查看沙箱图片',
  tavily_search: '搜索互联网',
  tavily_extract: '提取网页',
  tavily_crawl: '爬取站点',
  tavily_research: '发起网络研究',
  tavily_research_result: '查询研究结果',
  search_knowledge: '搜索知识库',
  delegate_tasks: '分派子任务',
  read_document: '读取材料',
  read_document_blocks: '读取文章结构',
  get_document_capabilities: '了解文章格式',
  inspect_document_candidate: '检查文章候选',
  revise_document_candidate: '修订文章候选',
  discard_document_candidate: '放弃文章候选',
  apply_document_candidate: '保存文章',
  prepare_document_edit: '生成修改候选',
  prepare_document_create: '生成文章候选',
  read_capture: '读取收集条目',
  list_connection_tools: '查看可用服务',
  query_connection: '查询服务',
  create_capture_note: '整理收集条目',
  list_connection_actions: '检查可用服务操作',
  prepare_connection_action: '准备服务操作提案',
  plan_enter: '梳理任务目标',
  plan_write: '更新工作计划',
  load_skill_through_path: '加载技能',
  ask_user: '向用户确认',
  manage_schedule: '管理定时计划',
};

function label(action: string) {
  if (action.startsWith('preparing:')) return `正在准备：${tools[action.slice('preparing:'.length)] ?? '工具操作'}`;
  return tools[action] ?? '工具操作';
}

const activityGroups = {
  reading: { label: '阅读资料', tool: 'read_document' },
  searching: { label: '查询资料', tool: 'tavily_search' },
  commands: { label: '运行命令', tool: 'execute' },
  schedules: { label: '管理定时计划', tool: 'manage_schedule' },
  editing: { label: '修改内容', tool: 'prepare_document_edit' },
  other: { label: '其他操作', tool: 'delegate_tasks' },
} as const;

type ActivityGroup = keyof typeof activityGroups;
const activityGroupOrder = Object.keys(activityGroups) as ActivityGroup[];

function activityGroup(tool: string): ActivityGroup {
  if (
    /^(tavily_|search_knowledge$|search_references$|glob_files$|grep_files$|list_files$|query_connection$)/.test(tool)
  )
    return 'searching';
  if (tool === 'manage_schedule') return 'schedules';
  if (tool === 'execute') return 'commands';
  if (
    /^(write_file$|edit_file$|publish_workspace_output$|(?:prepare|apply|revise)_document_|create_capture_note$)/.test(
      tool,
    )
  ) {
    return 'editing';
  }
  if (/^(read_|inspect_|open_reference$|load_skill_through_path$|get_document_capabilities$)/.test(tool))
    return 'reading';
  return 'other';
}

export function TaskProgress({
  task,
  hasText,
  createdSchedules = 0,
  executionActions,
  api,
  scope,
  onOpenWorkspaceFile,
}: {
  task: PersonalTask;
  hasText: boolean;
  createdSchedules?: number | undefined;
  executionActions?: ReactNode | undefined;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const active = task.status === 'running' || task.status === 'stopping';
  const live = (task.activityEvents ?? []).flatMap(event =>
    event.payload.executionItem ? [event.payload.executionItem] : [],
  );
  const [expanded, setExpanded] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const recordScroll = useRef<HTMLDivElement>(null);
  const recordTail = useRef<HTMLDivElement>(null);
  const recordTrigger = useRef<HTMLButtonElement>(null);
  const paginationButton = useRef<HTMLButtonElement>(null);
  const [recordSummary, setRecordSummary] = useState<{ groups: Map<ActivityGroup, number>; partial: boolean } | null>(
    null,
  );
  const historyAnchor = useRef<{ element: Element; top: number; restoreFocus: boolean } | null>(null);
  const historyKey = JSON.stringify([scope, task.id, task.goalRevision]);
  const [history, setHistory] = useState<{
    key: string;
    items: ExecutionItem[];
    nextCursor?: string | undefined;
  }>({ key: historyKey, items: [] });
  const cursor = history.key === historyKey ? history.nextCursor : undefined;
  const [historyError, setHistoryError] = useState<'initial' | 'more' | null>(null);
  const historyRequest = useRef(0);
  const earlierAbort = useRef<AbortController | null>(null);
  const refreshAfterEarlier = useRef(false);
  const [resolvedHistory, setResolvedHistory] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const approvalRevision = (task.proposals ?? []).map(proposal => `${proposal.id}:${proposal.status}`).join('|');
  const moving =
    active && task.status !== 'stopping' && (!hasText || (task.currentAction && task.currentAction !== 'model'));

  useEffect(() => {
    return () => {
      earlierAbort.current?.abort();
      earlierAbort.current = null;
      refreshAfterEarlier.current = false;
      historyAnchor.current = null;
    };
  }, [historyKey]);

  useEffect(() => {
    if (!expanded || !api?.executionItems) return;
    if (earlierAbort.current) {
      refreshAfterEarlier.current = true;
      return;
    }
    const abort = new AbortController();
    const request = ++historyRequest.current;
    setLoading(true);
    setHistoryError(previous => (previous === 'more' ? previous : null));
    void api
      .executionItems(task.id, undefined, abort.signal)
      .then(page => {
        if (abort.signal.aborted || request !== historyRequest.current) return;
        setHistory(previous => {
          // A refresh may overlap pages the reader has already opened.
          const boundary = page.items.at(-1);
          const index =
            previous.key === historyKey && page.nextCursor && boundary
              ? previous.items.findIndex(item => item.id === boundary.id)
              : -1;
          if (index < 0) return { ...page, key: historyKey };
          return { ...previous, items: [...page.items, ...previous.items.slice(index + 1)] };
        });
      })
      .catch(() => {
        if (!abort.signal.aborted && request === historyRequest.current) {
          setHistoryError(previous => (previous === 'more' ? previous : 'initial'));
        }
      })
      .finally(() => {
        if (!abort.signal.aborted && request === historyRequest.current) {
          setResolvedHistory(historyKey);
          setLoading(false);
        }
      });
    return () => {
      abort.abort();
      historyRequest.current++;
    };
  }, [task.id, historyKey, expanded, active, api, reload, approvalRevision]);

  const merged = new Map<string, ExecutionItem>();
  for (const item of [...[...(history.key === historyKey ? history.items : [])].reverse(), ...live]) {
    const previous = merged.get(item.id);
    if (!previous || item.revision >= previous.revision) merged.set(item.id, item);
  }
  const items = [...merged.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const visibleItems = items.filter(item => item.status !== 'final_candidate' || !hasText);
  const hasItems = visibleItems.length > 0;

  async function earlier() {
    if (!api || !cursor || loading || earlierAbort.current) return;
    const abort = new AbortController();
    earlierAbort.current = abort;
    setLoading(true);
    setHistoryError(null);
    try {
      const page = await api.executionItems(task.id, cursor, abort.signal);
      if (abort.signal.aborted) return;
      const viewport = recordScroll.current;
      if (viewport) {
        const bounds = viewport.getBoundingClientRect();
        const firstVisible = Array.from(viewport.querySelectorAll('[data-execution-record]')).find(element => {
          const step = element.getBoundingClientRect();
          return step.bottom > bounds.top && step.top < bounds.bottom;
        });
        if (firstVisible) {
          historyAnchor.current = {
            element: firstVisible,
            top: firstVisible.getBoundingClientRect().top,
            restoreFocus: !page.nextCursor && document.activeElement === paginationButton.current,
          };
        }
      }
      setHistory(previous => ({
        key: historyKey,
        items: [...previous.items, ...page.items],
        nextCursor: page.nextCursor,
      }));
    } catch {
      if (!abort.signal.aborted) setHistoryError('more');
    } finally {
      if (earlierAbort.current === abort) {
        earlierAbort.current = null;
        setLoading(false);
        if (refreshAfterEarlier.current) {
          refreshAfterEarlier.current = false;
          setReload(value => value + 1);
        }
      }
    }
  }

  useLayoutEffect(() => {
    const anchor = historyAnchor.current;
    historyAnchor.current = null;
    const viewport = recordScroll.current;
    if (!anchor?.element.isConnected || !viewport) return;
    const nextTop = viewport.scrollTop + anchor.element.getBoundingClientRect().top - anchor.top;
    const missingSpace = Math.ceil(nextTop - (viewport.scrollHeight - viewport.clientHeight));
    if (missingSpace > 0) {
      // A short recent page may have empty space below its last event.
      // Keep that space available so the browser can restore the reading position.
      const tail = recordTail.current;
      if (tail) {
        const previousHeight = tail.offsetHeight;
        tail.hidden = false;
        tail.style.height = `${previousHeight + missingSpace}px`;
      }
    }
    viewport.scrollTop = nextTop;
    if (anchor.restoreFocus) viewport.focus({ preventScroll: true });
  }, [history]);

  function handleOpenChange(next: boolean) {
    setExpanded(next);
    if (!next) {
      setRecordOpen(false);
      setRecordSummary(null);
      earlierAbort.current?.abort();
      earlierAbort.current = null;
      refreshAfterEarlier.current = false;
      historyRequest.current++;
      setLoading(false);
    } else if (api?.executionItems) {
      setLoading(true);
    }
  }

  const seconds = Math.floor(task.activeMillis / 1000);
  const formattedDuration = seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  const noteworthy = visibleItems.filter(
    item =>
      item.kind === 'tool' &&
      ['failed', 'needs_correction', 'interrupted', 'unknown', 'rejected', 'waiting_confirmation'].includes(
        item.status,
      ),
  );
  const latestIssue = noteworthy.at(-1);
  const pendingProposals = task.proposals?.filter(proposal => proposal.status === 'pending') ?? [];
  const deliveries = task.deliveries ?? [];
  const gap = deliveries.find(
    item => item.required && item.status !== 'delivered' && item.status !== 'pending_approval',
  );
  const delivered = deliveries.find(item => item.kind !== 'answer' && item.status === 'delivered');
  function settledTitle() {
    switch (task.status) {
      case 'waiting_confirmation':
        return pendingProposals.some(proposal => proposal.kind === 'user_input') ? '等待你回答问题' : '等待你确认操作';
      case 'blocked':
        if (task.blocker === 'external_outcome_unknown') return '操作结果待核实';
        if (latestIssue && latestIssue.errorCode && latestIssue.errorCode === task.blocker) {
          return `${label(latestIssue.name)} · ${executionStatusLabels[latestIssue.status]}`;
        }
        return '任务已暂停';
      case 'cancelled':
        return '任务已停止';
      case 'queued':
        return '等待执行';
      case 'completed': {
        let result = '处理完成';
        if (gap) result = `${gap.label} · ${deliveryStatusLabels[gap.status]}`;
        else if (createdSchedules)
          result = createdSchedules === 1 ? '已创建定时计划' : `已创建 ${createdSchedules} 个定时计划`;
        else if (delivered) result = `已交付 · ${delivered.label}`;
        else if (task.answer?.trim()) result = '已回复';
        return seconds > 0 ? `${result} · ${formattedDuration}` : result;
      }
      default:
        return '执行记录';
    }
  }
  const runningTool = visibleItems.filter(item => item.kind === 'tool' && item.status === 'running').at(-1);
  const currentTool = task.currentAction && task.currentAction !== 'model' ? task.currentAction : runningTool?.name;
  const title =
    task.status === 'stopping'
      ? '正在停止'
      : moving
        ? task.workflow
          ? {
              read_source: '正在读取材料',
              draft: task.workflow.type === 'organize_capture' ? '正在起草内容' : '正在生成新图',
              render: '正在渲染图表',
              visual_review: '正在检查图表',
              prepare_review: '正在准备审阅',
            }[task.workflow.step]
          : currentTool
            ? label(currentTool)
            : '思考中'
        : active
          ? '正在回复'
          : settledTitle();

  const groups = new Map<ActivityGroup, number>();
  for (const item of items) {
    if (item.kind !== 'tool' || item.status !== 'completed' || item.name.startsWith('preparing:')) continue;
    const group = activityGroup(item.name);
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  // Older snapshots may contain only action announcements. They are useful in
  // the record, but lack call IDs and cannot supply reliable summary counts.
  const legacyActions = new Map<string, string>();
  for (const event of task.activityEvents ?? []) {
    const action = event.kind === 'activity' ? event.payload.task?.currentAction : undefined;
    if (action && action !== 'model' && !action.startsWith('preparing:')) legacyActions.set(event.eventId, action);
  }

  const thinking = (task.activityEvents ?? [])
    .filter(event => event.kind === 'thinking_delta')
    .map(event => event.payload.text ?? '')
    .join('');
  const lastEvent = (task.activityEvents ?? []).at(-1);
  const isThinkingStreaming =
    Boolean(thinking) &&
    active &&
    !hasText &&
    (!task.currentAction || task.currentAction === 'model') &&
    (!hasItems || lastEvent?.kind === 'thinking_delta');

  const sandboxExitByCallId = useMemo(() => {
    const map = new Map<string, number>();
    for (const command of task.sandboxCommands ?? []) {
      if (command.callId && typeof command.exitCode === 'number') {
        map.set(command.callId, command.exitCode);
      }
    }
    return map;
  }, [task.sandboxCommands]);

  const hasMessageItems = visibleItems.some(item => item.kind === 'message');
  const showMessageHistoryFallback = !hasMessageItems && (!api?.executionItems || resolvedHistory === historyKey);
  const completedCollapsed = task.status === 'completed' && !expanded;
  const mayHaveRecords =
    !!api?.executionItems ||
    hasItems ||
    !!thinking ||
    !!task.plan ||
    legacyActions.size > 0 ||
    !!task.messageHistory?.items.length ||
    !!task.messageHistory?.nextCursor ||
    !!task.closedMessages?.length;

  const summaryGroups = recordSummary?.groups ?? groups;
  const summaryPartial = recordSummary?.partial ?? Boolean(cursor);

  function handleRecordChange(next: boolean) {
    setRecordOpen(next);
    // Browsing additional pages must not change the layout behind the record.
    setRecordSummary(next ? { groups, partial: Boolean(cursor) } : null);
    if (!next && earlierAbort.current) {
      earlierAbort.current.abort();
      earlierAbort.current = null;
      setLoading(false);
      if (refreshAfterEarlier.current) {
        refreshAfterEarlier.current = false;
        setReload(value => value + 1);
      }
    }
  }

  return (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed={completedCollapsed ? 'true' : undefined}
      className={cn(
        'min-w-0 text-[13px] text-kb-fg-muted transition-opacity duration-(--kb-dur-fast)',
        completedCollapsed ? 'my-1' : 'my-2',
      )}
    >
      <ChainOfThought
        open={expanded}
        onOpenChange={handleOpenChange}
        title={title}
        actions={executionActions}
        active={Boolean(moving)}
      >
        <div className="rounded-kb-control border border-kb-line bg-kb-surface px-3 py-2.5">
          {latestIssue && (
            <p className="mb-2 flex flex-wrap items-baseline gap-x-2 text-xs text-foreground">
              <span className="font-medium">步骤记录</span>
              <span className="text-warning">
                {label(latestIssue.name)} · {executionStatusLabels[latestIssue.status]}
              </span>
            </p>
          )}
          {summaryGroups.size > 0 && <p className="mb-1.5 text-xs font-medium text-foreground">已返回的工具调用</p>}
          {summaryGroups.size > 0 && (
            <ul aria-label="操作摘要" className="m-0 list-none space-y-1.5 p-0">
              {activityGroupOrder.map(key => {
                const count = summaryGroups.get(key);
                if (!count) return null;
                const group = activityGroups[key];
                const { Icon } = resolveToolIcon(group.tool);
                return (
                  <li key={key} className="flex items-center gap-2">
                    <Icon aria-hidden className="size-3.5 shrink-0 text-kb-fg-faint" />
                    <span className="flex-1">{group.label}</span>
                    <span className="tabular-nums text-kb-fg-faint">{count} 次</span>
                  </li>
                );
              })}
            </ul>
          )}
          {summaryPartial && summaryGroups.size > 0 && (
            <p className="mt-2 mb-0 text-xs text-kb-fg-muted">仅统计已加载的步骤</p>
          )}
          {loading && !recordOpen && summaryGroups.size === 0 && (
            <p role="status" className="m-0 text-xs text-kb-fg-muted">
              正在读取执行详情…
            </p>
          )}
          {historyError === 'initial' && !recordOpen && (
            <div role="alert" className="flex items-center gap-2 text-xs">
              读取执行记录失败
              <Button size="sm" variant="ghost" onClick={() => setReload(value => value + 1)}>
                重试
              </Button>
            </div>
          )}
          {!loading && !historyError && !mayHaveRecords && (
            <p className="m-0 text-xs text-kb-fg-muted">
              {task.toolCalls > 0 ? '详细调用记录暂未同步。' : '尚无工具调用记录。'}
            </p>
          )}
          {mayHaveRecords && (
            <Sheet open={recordOpen} onOpenChange={handleRecordChange}>
              <SheetTrigger asChild>
                <Button
                  ref={recordTrigger}
                  data-timeline-read=""
                  size="sm"
                  variant="ghost"
                  className={cn('h-8 px-1 text-kb-fg hover:text-kb-accent', summaryGroups.size > 0 && 'mt-2')}
                >
                  查看完整记录
                  <ArrowRight aria-hidden className="size-3.5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="right"
                aria-describedby={undefined}
                onCloseAutoFocus={event => {
                  event.preventDefault();
                  recordTrigger.current?.focus({ preventScroll: true });
                }}
                onPointerDown={event => event.stopPropagation()}
                onTouchStart={event => event.stopPropagation()}
                onWheel={event => event.stopPropagation()}
                onKeyDown={event => event.stopPropagation()}
                className="cuelark-agent w-full max-w-[34rem] gap-0 overflow-hidden border-0 p-0 sm:border-l"
              >
                <header className="shrink-0 border-b border-kb-line px-4 py-4 sm:px-6">
                  <SheetTitle>完整执行记录</SheetTitle>
                </header>
                {cursor && (
                  <div
                    role="group"
                    aria-label="执行记录分页"
                    className="flex min-h-11 shrink-0 items-center justify-center gap-2 border-b border-kb-line px-4 sm:px-6"
                  >
                    {!loading && historyError && (
                      <span role="alert" className="text-xs text-kb-warning">
                        {historyError === 'more' ? '其余步骤未能加载。' : '暂时无法加载执行步骤。'}
                      </span>
                    )}
                    <Button
                      ref={paginationButton}
                      size="sm"
                      variant="secondary"
                      className="rounded-full bg-kb-subtle shadow-none"
                      aria-busy={loading}
                      aria-disabled={loading}
                      onClick={() => {
                        if (loading) return;
                        if (historyError === 'initial') setReload(value => value + 1);
                        else void earlier();
                      }}
                    >
                      {loading ? (
                        <span role="status">正在读取…</span>
                      ) : historyError ? (
                        '重试'
                      ) : (
                        <>
                          <ArrowUp aria-hidden className="size-3.5" />
                          查看更早步骤
                        </>
                      )}
                    </Button>
                  </div>
                )}
                <div
                  ref={recordScroll}
                  data-slot="execution-record-scroll"
                  role="region"
                  aria-label="执行时间线"
                  tabIndex={0}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 [overflow-anchor:none] sm:px-6"
                >
                  {!cursor && loading && resolvedHistory !== historyKey && (
                    <p role="status" className="m-0">
                      正在读取执行详情…
                    </p>
                  )}
                  {!cursor && historyError === 'initial' && (
                    <div role="alert" className="flex items-center gap-2 text-xs text-kb-warning">
                      暂时无法加载执行步骤。
                      <Button size="sm" variant="ghost" onClick={() => setReload(value => value + 1)}>
                        重试
                      </Button>
                    </div>
                  )}
                  {thinking && <Reasoning streaming={isThinkingStreaming}>{thinking}</Reasoning>}
                  {showMessageHistoryFallback && <MessageHistory key={historyKey} task={task} api={api} />}
                  {loading && !hasItems && (
                    <div aria-hidden className="space-y-1.5 py-1">
                      <Skeleton className="h-3 w-48" />
                      <Skeleton className="h-3 w-36" />
                    </div>
                  )}
                  {hasItems ? (
                    <ol className="m-0 grid list-none gap-2 p-0">
                      {visibleItems.map(item => (
                        <li key={item.id} data-execution-record={item.id} data-execution-kind={item.kind}>
                          <ExecutionItemView
                            item={item}
                            api={api}
                            label={label(item.name)}
                            visible={recordOpen}
                            sandboxExitCode={item.callId ? sandboxExitByCallId.get(item.callId) : undefined}
                            onOpenWorkspaceFile={
                              onOpenWorkspaceFile &&
                              (path => {
                                handleRecordChange(false);
                                onOpenWorkspaceFile(path);
                              })
                            }
                          />
                        </li>
                      ))}
                    </ol>
                  ) : legacyActions.size > 0 ? (
                    <ol className="m-0 grid list-none gap-2 p-0">
                      {[...legacyActions].map(([id, action]) => {
                        const { category, Icon } = resolveToolIcon(action);
                        return (
                          <ChainOfThoughtStep
                            key={id}
                            status="recorded"
                            icon={<Icon aria-hidden data-tool-icon={category} />}
                            label={label(action)}
                          />
                        );
                      })}
                    </ol>
                  ) : !loading && !historyError && !task.workflow ? (
                    <p className="m-0 text-xs text-kb-fg-muted">尚无工具调用记录。</p>
                  ) : null}
                  {task.plan && <Plan text={task.plan} />}
                  <div ref={recordTail} aria-hidden hidden className="mt-0!" />
                </div>
              </SheetContent>
            </Sheet>
          )}
        </div>
      </ChainOfThought>
    </div>
  );
}
