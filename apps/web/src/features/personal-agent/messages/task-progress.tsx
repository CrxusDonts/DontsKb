import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClient, QueryClientContext, QueryClientProvider } from '@tanstack/react-query';
import { ArrowUpRight, ChevronsUpDown, MessageSquare } from 'lucide-react';
import { type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChainOfThought, ChainOfThoughtStep } from '../cuelark/chain-of-thought';
import { Plan } from '../cuelark/plan';
import { Reasoning } from '../cuelark/reasoning';
import { TextShimmer } from '../cuelark/text-shimmer';
import type { PersonalTask } from '../runtime/task-stream';
import {
  type ExecutionApi,
  ExecutionBatchView,
  type ExecutionItem,
  ExecutionItemView,
  executionStatusLabels,
  groupExecutionItems,
  isExecutionFailure,
} from './execution-item';

export { BATCHABLE_READ_TOOLS, type ExecutionTimelineEntry, groupExecutionItems } from './execution-item';

import { MessageHistory } from './message-history';
import { deliveryStatusLabels } from './task-banner';

export const TOOL_DISPLAY_LABELS: Record<string, string> = {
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
  context_compaction: '自动压缩上下文',
};

const tools = TOOL_DISPLAY_LABELS;

export function toolDisplayLabel(name: string, displayLabel?: string | null): string {
  const custom = displayLabel?.trim();
  if (custom) return custom;
  return TOOL_DISPLAY_LABELS[name] ?? name;
}

function label(action: string) {
  if (action.startsWith('preparing:')) return `正在准备：${tools[action.slice('preparing:'.length)] ?? '工具操作'}`;
  return tools[action] ?? '工具操作';
}

export function TaskProgress({
  task,
  hasText,
  createdSchedules = 0,
  executionActions,
  api,
  scope,
  onOpenWorkspaceFile,
  onOpenWorkspaceTrace,
}: {
  task: PersonalTask;
  hasText: boolean;
  createdSchedules?: number | undefined;
  executionActions?: ReactNode | undefined;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
  onOpenWorkspaceTrace?: (() => void) | undefined;
}) {
  const outerQueryClient = useContext(QueryClientContext);
  const [localQueryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const active = task.status === 'running' || task.status === 'stopping';
  const live = useMemo(
    () =>
      (task.activityEvents ?? []).flatMap(event => (event.payload.executionItem ? [event.payload.executionItem] : [])),
    [task.activityEvents],
  );
  const taskKey = JSON.stringify([scope, task.id]);
  const historyKey = JSON.stringify([scope, task.id, task.goalRevision]);
  const [expansion, setExpansion] = useState<{ key: string; open: boolean }>();
  const [stepChoices, setStepChoices] = useState<{
    key: string;
    map: Record<string, { failureRevision: number; open: boolean }>;
  }>({ key: historyKey, map: {} });
  const activeStepMap = stepChoices.key === historyKey ? stepChoices.map : {};
  const setStepOpenState = (id: string, failureRevision: number, nextOpen: boolean) => {
    setStepChoices(previous => ({
      key: historyKey,
      map: {
        ...(previous.key === historyKey ? previous.map : {}),
        [id]: { failureRevision, open: nextOpen },
      },
    }));
  };
  const expanded =
    expansion?.key === taskKey
      ? expansion.open
      : active ||
        (task.status === 'blocked' &&
          !['model_output_limit', 'model_request_timeout', 'answer_citations_unverified'].includes(task.blocker ?? ''));
  const inlineTrace = useRef<HTMLDivElement>(null);
  const paginationButton = useRef<HTMLButtonElement>(null);
  const historyAnchor = useRef<{
    container: HTMLElement | null;
    element: Element;
    top: number;
    restoreFocus: boolean;
  } | null>(null);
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
    if ((!expanded && !active) || !api?.executionItems) return;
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
          // A refresh may overlap pages the reader has already opened inline.
          const boundary = page.items.at(-1);
          const index =
            previous.key === historyKey && page.nextCursor && boundary
              ? previous.items.findIndex(item => item.id === boundary.id)
              : -1;
          if (index < 0) return { ...page, key: historyKey };
          return {
            ...previous,
            items: [...page.items, ...previous.items.slice(index + 1)],
          };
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

  const visibleItems = useMemo(() => {
    const merged = new Map<string, ExecutionItem>();
    const historyItems = history.key === historyKey ? history.items : [];
    for (const item of [...[...historyItems].reverse(), ...live]) {
      const previous = merged.get(item.id);
      if (!previous || item.revision >= previous.revision) merged.set(item.id, item);
    }
    const items = [...merged.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    return items.filter(item => item.status !== 'final_candidate' || !hasText);
  }, [history, historyKey, live, hasText]);
  const timelineEntries = useMemo(() => groupExecutionItems(visibleItems), [visibleItems]);
  const hasItems = timelineEntries.length > 0;

  function findScrollContainer(node: HTMLElement | null): HTMLElement | null {
    let parent = node?.parentElement ?? null;
    while (parent) {
      const overflowY = getComputedStyle(parent).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return null;
  }

  async function earlier() {
    if (!api || !cursor || loading || earlierAbort.current) return;
    setExpansion({ key: taskKey, open: true });
    const abort = new AbortController();
    earlierAbort.current = abort;
    setLoading(true);
    setHistoryError(null);
    try {
      const page = await api.executionItems(task.id, cursor, abort.signal);
      if (abort.signal.aborted) return;
      const traceNode = inlineTrace.current;
      const firstRecord = traceNode?.querySelector('[data-execution-record]') ?? null;
      if (firstRecord) {
        historyAnchor.current = {
          container: findScrollContainer(traceNode),
          element: firstRecord,
          top: firstRecord.getBoundingClientRect().top,
          restoreFocus: !page.nextCursor && document.activeElement === paginationButton.current,
        };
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
    if (!anchor?.element.isConnected) return;
    const delta = anchor.element.getBoundingClientRect().top - anchor.top;
    if (anchor.container && delta !== 0) {
      anchor.container.scrollTop += delta;
    }
    if (anchor.restoreFocus) {
      const focusable = anchor.element.querySelector<HTMLElement>('button, [tabindex]');
      focusable?.focus({ preventScroll: true });
    }
  }, [history]);

  function handleOpenChange(next: boolean) {
    setExpansion({ key: taskKey, open: next });
    if (!next) {
      setStepChoices({ key: historyKey, map: {} });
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
          return `${latestIssue.displayLabel?.trim() || label(latestIssue.name)} · ${executionStatusLabels[latestIssue.status]}`;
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
  const runningTool = visibleItems
    .filter(item => (item.kind === 'tool' || item.kind === 'compaction') && item.status === 'running')
    .at(-1);
  const currentTool = task.currentAction && task.currentAction !== 'model' ? task.currentAction : runningTool?.name;
  const currentToolLabel =
    currentTool && runningTool?.displayLabel?.trim() && currentTool === runningTool.name
      ? runningTool.displayLabel.trim()
      : currentTool
        ? label(currentTool)
        : null;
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
          : (currentToolLabel ?? '思考中')
        : active
          ? '正在回复'
          : settledTitle();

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
    lastEvent?.kind === 'thinking_delta';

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
  const hasMessageFallbackContent =
    showMessageHistoryFallback &&
    hasText &&
    Boolean(task.closedMessages?.length || task.messageHistory?.items.length || task.messageHistory?.nextCursor);
  const hasExpandableContent =
    hasItems ||
    Boolean(thinking) ||
    Boolean(task.plan) ||
    hasMessageFallbackContent ||
    Boolean(cursor) ||
    historyError !== null;
  const activeIdleThinking = active && !hasExpandableContent;
  const completedCollapsed = task.status === 'completed' && !expanded;
  const stepTotal = timelineEntries.length;
  const stepDone = timelineEntries.filter(
    entry =>
      entry.kind === 'batch' ||
      entry.item.kind === 'message' ||
      entry.item.status === 'completed' ||
      entry.item.status === 'final_candidate',
  ).length;
  const hasFailedStep = timelineEntries.some(
    entry => entry.kind === 'single' && entry.item.kind === 'tool' && isExecutionFailure(entry.item.status),
  );
  const headerMeta = active
    ? [stepTotal > 0 ? `${stepDone}/${stepTotal}` : null, seconds > 0 ? formattedDuration : null]
        .filter(Boolean)
        .join(' · ') || undefined
    : expanded && stepTotal > 0
      ? `${stepDone}/${stepTotal}`
      : undefined;
  const headerProgress = active
    ? stepTotal > 0
      ? Math.min(0.95, Math.max(0.12, stepDone / stepTotal))
      : undefined
    : expanded && stepTotal > 0
      ? hasFailedStep
        ? stepDone > 0
          ? stepDone / stepTotal
          : 1
        : stepDone / stepTotal
      : undefined;
  const headerProgressTone: 'amber' | 'danger' | 'muted' = hasFailedStep
    ? 'danger'
    : !active && stepDone < stepTotal
      ? 'muted'
      : 'amber';
  const canOpenProcess =
    !active &&
    Boolean(onOpenWorkspaceTrace) &&
    (hasItems ||
      (task.toolCalls ?? 0) > 0 ||
      (task.modelRequests ?? 0) > 0 ||
      (task.delegatedTasks?.length ?? 0) > 0 ||
      (task.materials?.length ?? 0) > 0);
  const settledEmptyDirectReply =
    !active && !loading && !hasExpandableContent && !canOpenProcess && !task.workflow && (task.toolCalls ?? 0) === 0;
  const outputTokens =
    task.executionUsage && typeof task.executionUsage.outputTokensUsed === 'number' && task.executionUsage.outputTokensUsed > 0
      ? task.executionUsage.outputTokensUsed
      : null;
  const footerSummary = [
    outputTokens !== null ? `${outputTokens.toLocaleString('zh-CN')} tokens` : stepTotal > 0 ? `${stepTotal} 步` : null,
    seconds > 0 ? formattedDuration : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const timeline = (
    <div key={historyKey} className="grid min-w-0 grid-cols-1 gap-2.5">
      {thinking && <Reasoning streaming={isThinkingStreaming}>{thinking}</Reasoning>}
      {showMessageHistoryFallback && hasText && <MessageHistory key={historyKey} task={task} api={api} />}
      {(cursor || historyError === 'more') && (
        <div
          role="group"
          aria-label="执行记录分页"
          className="flex flex-wrap items-center gap-2 ps-8 text-xs text-kb-ink-2"
        >
          {!loading && historyError === 'more' && (
            <span role="alert" className="text-xs text-kb-warning">
              其余步骤未能加载。
            </span>
          )}
          <Button
            ref={paginationButton}
            data-timeline-read=""
            size="sm"
            variant="ghost"
            className="h-6 gap-1 px-1.5 text-xs text-kb-ink-2 hover:text-kb-ink"
            aria-busy={loading}
            aria-label={loading ? '正在读取更早步骤' : undefined}
            aria-disabled={loading}
            onClick={() => {
              if (loading) return;
              void earlier();
            }}
          >
            {historyError === 'more' ? (
              '重试'
            ) : (
              <>
                <ChevronsUpDown aria-hidden className="size-3.5" />
                展开更早步骤
              </>
            )}
          </Button>
        </div>
      )}
      {hasItems ? (
        <ol aria-label="执行时间线" className="m-0 flex min-w-0 list-none flex-col p-0">
          {timelineEntries.map(entry => {
            const handleOpenFile =
              onOpenWorkspaceFile &&
              ((path: string) => {
                onOpenWorkspaceFile(path);
              });
            if (entry.kind === 'batch') {
              const batchChoice = activeStepMap[entry.id];
              return (
                <ChainOfThoughtStep
                  key={entry.id}
                  status="complete"
                  className="pb-1.5 last:pb-0"
                  data-execution-record={entry.id}
                  data-execution-batch={entry.toolName}
                  data-execution-count={entry.items.length}
                >
                  <ExecutionBatchView
                    toolName={entry.toolName}
                    label={entry.items[0]?.displayLabel?.trim() || tools[entry.toolName] || entry.toolName}
                    items={entry.items}
                    totalDurationMillis={entry.totalDurationMillis}
                    api={api}
                    scope={scope}
                    visible={expanded}
                    inTimelineRail
                    controlledOpen={batchChoice?.open}
                    onControlledOpenChange={nextOpen => setStepOpenState(entry.id, 0, nextOpen)}
                    onOpenWorkspaceFile={handleOpenFile}
                  />
                </ChainOfThoughtStep>
              );
            }
            const { item } = entry;
            const itemFailed = item.kind === 'tool' && isExecutionFailure(item.status);
            const itemFailureRev = itemFailed ? item.revision : 0;
            const savedChoice = activeStepMap[item.id];
            const controlledOpen =
              savedChoice && savedChoice.failureRevision === itemFailureRev ? savedChoice.open : itemFailed;
            const content = (
              <ExecutionItemView
                item={item}
                api={api}
                scope={scope}
                label={item.displayLabel?.trim() || tools[item.name] || item.name}
                visible={expanded}
                inTimelineRail
                controlledOpen={controlledOpen}
                onControlledOpenChange={nextOpen => setStepOpenState(item.id, itemFailureRev, nextOpen)}
                sandboxExitCode={item.callId ? sandboxExitByCallId.get(item.callId) : undefined}
                onOpenWorkspaceFile={handleOpenFile}
              />
            );
            if (item.kind === 'message') {
              return (
                <ChainOfThoughtStep
                  key={item.id}
                  status="recorded"
                  icon={<MessageSquare aria-hidden />}
                  className="pb-2 last:pb-0"
                  data-execution-record={item.id}
                  data-execution-kind="message"
                >
                  {content}
                </ChainOfThoughtStep>
              );
            }
            const stepStatus =
              item.kind === 'compaction'
                ? item.status === 'running'
                  ? 'active'
                  : 'complete'
                : isExecutionFailure(item.status)
                  ? 'error'
                  : item.status === 'running'
                    ? 'active'
                    : item.status === 'completed'
                      ? 'complete'
                      : 'pending';
            return (
              <ChainOfThoughtStep
                key={item.id}
                status={stepStatus}
                className="pb-1.5 last:pb-0"
                data-execution-record={item.id}
                data-execution-kind={item.kind}
              >
                {content}
              </ChainOfThoughtStep>
            );
          })}
        </ol>
      ) : !loading &&
        !historyError &&
        !task.workflow &&
        !thinking &&
        !task.plan &&
        !task.closedMessages?.length &&
        !task.messageHistory?.items.length &&
        task.toolCalls > 0 ? (
        <p className="m-0 text-xs text-kb-fg-muted">详细调用记录暂未同步。</p>
      ) : null}
      {task.plan && <Plan text={task.plan} />}
    </div>
  );

  const body = activeIdleThinking ? (
    <div
      role="group"
      aria-label="执行步骤"
      className="flex w-full min-w-0 max-w-[580px] items-center gap-2 py-0.5 text-sm font-medium text-kb-ink"
    >
      {Boolean(moving) && (
        <span
          data-testid="agent-activity-indicator"
          aria-hidden="true"
          className="relative inline-flex size-2 shrink-0 items-center justify-center"
        >
          <span className="absolute inset-0 animate-ping rounded-full bg-kb-amber/55 motion-reduce:hidden" />
          <span className="relative size-1.5 rounded-full bg-kb-amber" />
        </span>
      )}
      <span role={moving ? 'status' : undefined} className="min-w-0 truncate">
        {moving ? <TextShimmer>{title}</TextShimmer> : title}
      </span>
      {seconds > 0 && (
        <span className="kb-tabular shrink-0 font-mono text-xs font-normal text-kb-ink-2">
          · {formattedDuration}
        </span>
      )}
      {executionActions && <div className="ms-auto flex shrink-0 items-center gap-1">{executionActions}</div>}
    </div>
  ) : settledEmptyDirectReply ? (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed="true"
      className="flex w-full min-w-0 max-w-[580px] items-center gap-2 py-0.5 text-xs text-kb-ink-2 opacity-80"
    >
      <span className="min-w-0 truncate">{title}</span>
      {executionActions && <div className="ms-auto flex shrink-0 items-center gap-1">{executionActions}</div>}
    </div>
  ) : (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed={completedCollapsed ? 'true' : undefined}
      className={cn(
        'w-full min-w-0 max-w-[580px] text-[13px] text-kb-fg-muted transition-opacity duration-(--kb-dur-fast)',
        completedCollapsed ? 'opacity-80 hover:opacity-100' : '',
      )}
    >
      <ChainOfThought
        open={expanded}
        onOpenChange={handleOpenChange}
        title={title}
        meta={headerMeta}
        progress={headerProgress}
        progressTone={headerProgressTone}
        actions={executionActions}
        active={Boolean(moving)}
      >
        <div className="min-w-0">
          {loading && !hasItems && (
            <p role="status" className="m-0 text-xs text-kb-fg-muted">
              <Spinner className="me-1.5 align-middle" />
              正在读取执行详情…
            </p>
          )}
          {historyError === 'initial' && (
            <div role="alert" className="flex items-center gap-2 text-xs">
              读取执行记录失败
              <Button size="sm" variant="ghost" onClick={() => setReload(value => value + 1)}>
                重试
              </Button>
            </div>
          )}
          <div
            ref={inlineTrace}
            className="min-w-0"
            onFocusCapture={() => {
              if (expansion?.key !== taskKey) setExpansion({ key: taskKey, open: true });
            }}
          >
            {timeline}
          </div>
          {canOpenProcess && (
            <div
              className={cn(
                'mt-2 flex flex-wrap items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline/70 pt-2 text-xs text-kb-ink-2',
                hasItems && 'ms-8',
              )}
            >
              <span className="kb-tabular font-mono text-[11.5px] text-kb-ink-2">{footerSummary}</span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-1.5 text-xs text-kb-ink-2 hover:text-kb-amber"
                onClick={onOpenWorkspaceTrace}
              >
                过程与耗时
                <ArrowUpRight aria-hidden className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      </ChainOfThought>
    </div>
  );

  return outerQueryClient ? body : <QueryClientProvider client={localQueryClient}>{body}</QueryClientProvider>;
}
