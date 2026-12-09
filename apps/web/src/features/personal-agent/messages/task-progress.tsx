import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClient, QueryClientContext, QueryClientProvider } from '@tanstack/react-query';
import { ArrowUpRight, ChevronsUpDown, MessageSquare, Sparkles } from 'lucide-react';
import { type ReactNode, useContext, useMemo, useState } from 'react';
import { usePrefersReducedMotion } from '../../../ui/use-media-query';
import { ChainOfThought, ChainOfThoughtStep } from '../cuelark/chain-of-thought';
import { Plan } from '../cuelark/plan';
import { Reasoning } from '../cuelark/reasoning';
import { TextShimmer } from '../cuelark/text-shimmer';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, ExecutionBatchView, ExecutionItemView, isExecutionFailure } from './execution-item';
import { MessageHistory } from './message-history';
import {
  deriveTaskProgressHeader,
  findCompletedAutoCompactions,
  TOOL_DISPLAY_LABELS,
} from './task-progress-meta';
import { useTaskExecutionHistory } from './use-task-execution-history';

export { BATCHABLE_READ_TOOLS, type ExecutionTimelineEntry, groupExecutionItems } from './execution-item';
export {
  type CompletedAutoCompaction,
  deriveTaskProgressHeader,
  findCompletedAutoCompactions,
  isTaskAutoCompacting,
  TOOL_DISPLAY_LABELS,
  toolDisplayLabel,
} from './task-progress-meta';

const tools = TOOL_DISPLAY_LABELS;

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
  const reducedMotion = usePrefersReducedMotion();

  const {
    historyKey,
    expanded,
    activeStepMap,
    setStepOpenState,
    inlineTrace,
    paginationButton,
    cursor,
    historyError,
    resolvedHistory,
    loading,
    visibleItems,
    timelineEntries,
    earlier,
    handleOpenChange,
    ensureExpandedOnFocus,
    retryInitialLoad,
  } = useTaskExecutionHistory({ task, hasText, api, scope });

  const hasItems = timelineEntries.length > 0;
  const header = deriveTaskProgressHeader({
    task,
    hasText,
    createdSchedules,
    visibleItems,
    timelineEntries,
    expanded,
    hasOpenWorkspaceTrace: Boolean(onOpenWorkspaceTrace),
  });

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
    Boolean(header.thinking) ||
    Boolean(task.plan) ||
    hasMessageFallbackContent ||
    Boolean(cursor) ||
    historyError !== null;
  const activeIdleThinking = header.active && !hasExpandableContent;
  const completedCollapsed = task.status === 'completed' && !expanded;
  const settledEmptyDirectReply =
    !header.active &&
    !loading &&
    !hasExpandableContent &&
    !header.canOpenProcess &&
    !task.workflow &&
    (task.toolCalls ?? 0) === 0;

  const timeline = (
    <div key={historyKey} className="grid min-w-0 grid-cols-1 gap-2.5">
      {header.thinking && <Reasoning streaming={header.isThinkingStreaming}>{header.thinking}</Reasoning>}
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
        !header.thinking &&
        !task.plan &&
        !task.closedMessages?.length &&
        !task.messageHistory?.items.length &&
        task.toolCalls > 0 ? (
        <p className="m-0 text-xs text-kb-fg-muted">详细调用记录暂未同步。</p>
      ) : null}
      {task.plan && <Plan text={task.plan} />}
    </div>
  );

  const completedCompactions = useMemo(() => findCompletedAutoCompactions(visibleItems), [visibleItems]);
  const completedCompactionLabel = useMemo(() => {
    if (completedCompactions.length === 0) return null;
    const latest = completedCompactions.at(-1)!;
    const base =
      completedCompactions.length > 1
        ? `已自动压缩上下文（${completedCompactions.length} 次）`
        : '已自动压缩上下文';
    return latest.preview ? `${base} · ${latest.preview}` : base;
  }, [completedCompactions]);

  const liveCompactionBadge = header.autoCompacting ? (
    <div
      role="status"
      data-slot="auto-compaction-live"
      className={cn(
        'mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border-[0.5px] border-kb-amber/30 bg-kb-amber/8 px-2.5 py-0.5 text-[11.5px] font-normal text-kb-ink-2',
        !reducedMotion && 'motion-safe:animate-[kb-fade-in_240ms_var(--kb-ease-out)_both]',
        'motion-reduce:animate-none',
      )}
    >
      <Sparkles
        aria-hidden="true"
        className={cn(
          'size-3! shrink-0 text-kb-amber',
          !reducedMotion && 'motion-safe:animate-pulse',
          'motion-reduce:animate-none',
        )}
      />
      <span className="min-w-0 truncate">
        {reducedMotion ? (
          '正在自动压缩上下文…'
        ) : (
          <TextShimmer className="text-[11.5px]">正在自动压缩上下文…</TextShimmer>
        )}
      </span>
    </div>
  ) : null;

  const completedCompactionPill =
    !header.autoCompacting && completedCompactionLabel ? (
      <div className="mt-1.5 flex min-w-0 items-center">
        {onOpenWorkspaceTrace ? (
          <button
            type="button"
            data-slot="auto-compaction-pill"
            onClick={onOpenWorkspaceTrace}
            aria-label={`查看上下文压缩详情：${completedCompactionLabel}`}
            title="查看交接摘要与执行过程"
            className={cn(
              'inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-full border-[0.5px] border-kb-hairline bg-kb-well/55 px-2.5 text-[11.5px] font-normal text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-none',
              !reducedMotion && 'motion-safe:animate-[kb-fade-in_240ms_var(--kb-ease-out)_both]',
              'motion-reduce:animate-none',
            )}
          >
            <Sparkles aria-hidden="true" className="size-3! shrink-0 text-kb-amber/85" />
            <span className="min-w-0 truncate">{completedCompactionLabel}</span>
          </button>
        ) : (
          <span
            data-slot="auto-compaction-pill"
            className={cn(
              'inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border-[0.5px] border-kb-hairline bg-kb-well/55 px-2.5 text-[11.5px] font-normal text-kb-ink-2',
              !reducedMotion && 'motion-safe:animate-[kb-fade-in_240ms_var(--kb-ease-out)_both]',
              'motion-reduce:animate-none',
            )}
          >
            <Sparkles aria-hidden="true" className="size-3! shrink-0 text-kb-amber/85" />
            <span className="min-w-0 truncate">{completedCompactionLabel}</span>
          </span>
        )}
      </div>
    ) : null;

  const body = activeIdleThinking ? (
    <div
      role="group"
      aria-label="执行步骤"
      className="flex w-full min-w-0 items-center gap-2 py-0.5 text-sm font-medium text-kb-ink"
    >
      {header.autoCompacting ? (
        <span
          role="status"
          data-slot="auto-compaction-live"
          className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-kb-ink"
        >
          <Sparkles
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 text-kb-amber',
              !reducedMotion && 'motion-safe:animate-pulse',
              'motion-reduce:animate-none',
            )}
          />
          <span className="min-w-0 truncate">
            {reducedMotion ? '正在自动压缩上下文…' : <TextShimmer>正在自动压缩上下文…</TextShimmer>}
          </span>
        </span>
      ) : (
        <>
          {header.moving && (
            <span
              data-testid="agent-activity-indicator"
              aria-hidden="true"
              className="relative inline-flex size-2 shrink-0 items-center justify-center"
            >
              <span className="absolute inset-0 animate-ping rounded-full bg-kb-amber/55 motion-reduce:hidden" />
              <span className="relative size-1.5 rounded-full bg-kb-amber" />
            </span>
          )}
          <span role={header.moving ? 'status' : undefined} className="min-w-0 truncate">
            {header.moving ? <TextShimmer>{header.title}</TextShimmer> : header.title}
          </span>
        </>
      )}
      {header.seconds > 0 && (
        <span className="kb-tabular shrink-0 font-mono text-xs font-normal text-kb-ink-2">
          · {header.formattedDuration}
        </span>
      )}
      {executionActions && <div className="ms-auto flex shrink-0 items-center gap-1">{executionActions}</div>}
    </div>
  ) : settledEmptyDirectReply ? (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed="true"
      className="flex w-full min-w-0 items-center gap-2 py-0.5 text-xs text-kb-ink-2 opacity-80"
    >
      <span className="min-w-0 truncate">{header.title}</span>
      {executionActions && <div className="ms-auto flex shrink-0 items-center gap-1">{executionActions}</div>}
    </div>
  ) : (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed={completedCollapsed ? 'true' : undefined}
      className={cn(
        'w-full min-w-0 text-[13px] text-kb-fg-muted transition-opacity duration-(--kb-dur-fast)',
        completedCollapsed ? 'opacity-80 hover:opacity-100' : '',
      )}
    >
      <ChainOfThought
        open={expanded}
        onOpenChange={handleOpenChange}
        title={header.title}
        meta={header.headerMeta}
        progress={header.headerProgress}
        progressTone={header.headerProgressTone}
        actions={executionActions}
        active={header.moving}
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
              <Button size="sm" variant="ghost" onClick={retryInitialLoad}>
                重试
              </Button>
            </div>
          )}
          <div ref={inlineTrace} className="min-w-0" onFocusCapture={ensureExpandedOnFocus}>
            {timeline}
          </div>
          {header.canOpenProcess && (
            <div
              className={cn(
                'mt-2 flex flex-wrap items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline/70 pt-2 text-xs text-kb-ink-2',
                hasItems && 'ms-8',
              )}
            >
              <span className="kb-tabular font-mono text-[11.5px] text-kb-ink-2">{header.footerSummary}</span>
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
      {liveCompactionBadge}
      {completedCompactionPill}
    </div>
  );

  return outerQueryClient ? body : <QueryClientProvider client={localQueryClient}>{body}</QueryClientProvider>;
}
