import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { ChevronRight, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { ContextMeter, type ContextMeterSlice, formatTokenCount } from '../cuelark/context-meter';
import { isTaskAutoCompacting } from '../messages/task-progress-meta';
import type { ConversationMessage, PersonalTask } from '../runtime/task-stream';
import { isSupersededTask } from './latest-task-edit';

const ACTIVE_TASK_STATUSES = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);
const TERMINAL_TASK_STATUSES = new Set(['completed', 'blocked', 'cancelled']);

export type ConversationContextUsage = BackendComponents['schemas']['AgentConversationContextUsage'];
export type ConversationPromptCacheUsage = BackendComponents['schemas']['AgentConversationPromptCacheUsage'];

export interface ConversationSessionUsage {
  models: number;
  tools: number;
  duration: string;
  taskCount: number;
}

export interface ConversationCompactionState {
  disabled: boolean;
  reason: string | null;
}

export interface CompactionAvailability {
  canCompact: boolean;
  compacting: boolean;
  disabledReason: string | null;
}

function taskTimestamp(task: PersonalTask): number {
  const updated = task.updatedAt ? Date.parse(task.updatedAt) : Number.NaN;
  if (Number.isFinite(updated)) return updated;
  const created = task.createdAt ? Date.parse(task.createdAt) : Number.NaN;
  return Number.isFinite(created) ? created : Number.NaN;
}

function summarizeSessionUsage(tasks: readonly PersonalTask[]): ConversationSessionUsage {
  const activeTasks = tasks.filter(item => !isSupersededTask(item));
  const totals = activeTasks.reduce(
    (sum, item) => ({
      models: sum.models + (Number.isFinite(item.modelRequests) ? item.modelRequests : 0),
      tools: sum.tools + (Number.isFinite(item.toolCalls) ? item.toolCalls : 0),
      millis: sum.millis + (Number.isFinite(item.activeMillis) ? item.activeMillis : 0),
    }),
    { models: 0, tools: 0, millis: 0 },
  );
  const seconds = Math.floor(totals.millis / 1000);
  const duration = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return {
    models: totals.models,
    tools: totals.tools,
    duration,
    taskCount: activeTasks.length,
  };
}

function windowPolicySubtitle(usage: ConversationContextUsage): string {
  const hard = formatTokenCount(usage.hardWindowTokens);
  const trigger = formatTokenCount(usage.triggerTokens);
  const hasTrigger = usage.triggerTokens > 0 && usage.triggerTokens < usage.hardWindowTokens;
  const sourcePrefix =
    usage.windowSource === 'configured'
      ? `已配窗口 ${hard}`
      : usage.windowSource === 'inferred'
        ? `模型窗口 ${hard}`
        : `默认窗口 ${hard}`;
  const parts = [sourcePrefix];
  if (hasTrigger) parts.push(`约 ${trigger} 自动压缩`);
  const model = usage.modelName?.trim();
  if (model) parts.push(model);
  return parts.join(' · ');
}

function buildContextBreakdown(usage: ConversationContextUsage): ContextMeterSlice[] {
  const { breakdown } = usage;
  const slices: ContextMeterSlice[] = [{ label: '系统与工具', tokens: breakdown.systemAndTools }];
  if (breakdown.compactionSummary > 0) {
    slices.push({ label: '压缩摘要', tokens: breakdown.compactionSummary });
  }
  slices.push({
    label: '对话历史',
    detail: usage.historyTurns > 0 ? `(${usage.historyTurns} 轮)` : undefined,
    tokens: breakdown.history,
  });
  if (breakdown.workingSet > 0) {
    slices.push({ label: '工作集', tokens: breakdown.workingSet });
  }
  if (breakdown.currentTask > 0) {
    slices.push({ label: '当前任务', tokens: breakdown.currentTask });
  }
  return slices;
}

function computeCacheHitRate(cachedTokens: number, inputTokens: number): number {
  if (!Number.isFinite(inputTokens) || inputTokens <= 0) return 0;
  const safeCached = Number.isFinite(cachedTokens) ? cachedTokens : 0;
  return Math.round(Math.min(1, Math.max(0, safeCached / inputTokens)) * 100);
}

function PromptCacheBlock({ cache }: { cache: ConversationPromptCacheUsage }) {
  if (cache.inputTokens <= 0 || cache.settledRequests < 1) return null;

  const isHit = cache.cachedTokens > 0;
  const hitRate = computeCacheHitRate(cache.cachedTokens, cache.inputTokens);
  const highHit = hitRate >= 50;
  const hasLatest =
    isHit &&
    cache.settledRequests > 1 &&
    typeof cache.latestInputTokens === 'number' &&
    cache.latestInputTokens > 0 &&
    typeof cache.latestCachedTokens === 'number';
  const latestRate = hasLatest ? computeCacheHitRate(cache.latestCachedTokens!, cache.latestInputTokens!) : null;
  const detailText = isHit
    ? `本会话已命中 ${formatTokenCount(cache.cachedTokens)} / ${formatTokenCount(cache.inputTokens)} 输入${
        latestRate !== null ? ` · 最近 ${latestRate}%` : ''
      }`
    : `本会话已统计 ${formatTokenCount(cache.inputTokens)} 输入 · 尚无缓存命中`;

  return (
    <div
      data-slot="prompt-cache-usage"
      data-state={isHit ? 'hit' : 'miss'}
      className="grid gap-1.5 border-t-[0.5px] border-kb-hairline pt-2.5 text-left"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 text-kb-ink-2">
          {isHit ? (
            <span
              aria-hidden="true"
              className={cn('size-1.5 shrink-0 rounded-full', highHit ? 'bg-kb-success' : 'bg-kb-ink-3')}
            />
          ) : null}
          <span>缓存命中率</span>
        </span>
        {isHit ? (
          <span className={cn('font-mono tabular-nums font-medium', highHit ? 'text-kb-success' : 'text-kb-ink')}>
            {hitRate}%
          </span>
        ) : (
          <span className="font-mono tabular-nums text-kb-ink-2">0% · 未命中</span>
        )}
      </div>
      {isHit ? (
        <div
          data-slot="prompt-cache-bar"
          className="h-[3px] w-full overflow-hidden rounded-full bg-kb-well"
          aria-hidden="true"
        >
          <div
            data-part="cache-bar-fill"
            className={cn(
              'h-full origin-left rounded-full motion-safe:transition-transform motion-safe:duration-(--kb-dur-overlay) ease-cue',
              highHit ? 'bg-kb-success' : 'bg-kb-ink-2',
            )}
            style={{ transform: `scaleX(${hitRate / 100})` }}
          />
        </div>
      ) : null}
      <p
        className="m-0 truncate text-left font-mono text-[11px] leading-4 tabular-nums text-kb-ink-2"
        title={detailText}
      >
        {detailText}
      </p>
    </div>
  );
}

export function getConversationCompactionState({
  tasks,
  messages,
  hasSnapshot,
  compacting,
}: {
  tasks: readonly PersonalTask[];
  messages: readonly ConversationMessage[];
  hasSnapshot: boolean;
  compacting: boolean;
}): ConversationCompactionState {
  if (!hasSnapshot) {
    return { disabled: true, reason: '正在读取会话记录' };
  }
  if (compacting) {
    return { disabled: true, reason: '正在压缩上下文…' };
  }
  const hasActiveTask = tasks.some(
    task => !task.queueDisposition && !isSupersededTask(task) && ACTIVE_TASK_STATUSES.has(task.status),
  );
  if (hasActiveTask) {
    return { disabled: true, reason: '当前有任务运行、排队或等待确认，完成后可压缩上下文' };
  }
  const terminalTasks = tasks.filter(
    task => !task.queueDisposition && !isSupersededTask(task) && TERMINAL_TASK_STATUSES.has(task.status),
  );
  const hasForkHistory = messages.some(message => message.kind === 'fork_history');
  const compactionMessages = messages.filter(message => message.kind === 'compaction_summary');
  if (compactionMessages.length === 0) {
    if (terminalTasks.length === 0 && !hasForkHistory) {
      return { disabled: true, reason: '当前暂无可压缩的对话历史' };
    }
    return { disabled: false, reason: null };
  }
  let latestCompactionTime = -Infinity;
  for (const message of compactionMessages) {
    const parsed = Date.parse(message.createdAt);
    if (Number.isFinite(parsed) && parsed > latestCompactionTime) {
      latestCompactionTime = parsed;
    }
  }
  const hasNewTerminalTask = terminalTasks.some(task => {
    const parsed = taskTimestamp(task);
    return Number.isFinite(parsed) && Number.isFinite(latestCompactionTime) && parsed > latestCompactionTime;
  });
  if (!hasNewTerminalTask) {
    return { disabled: true, reason: '距上次压缩后暂无新的已完成对话' };
  }
  return { disabled: false, reason: null };
}

export function resolveCompactionAvailability(
  control:
    | {
        tasks: readonly PersonalTask[];
        messages: readonly ConversationMessage[];
        hasSnapshot: boolean;
        compacting: boolean;
        autoCompacting?: boolean | undefined;
        contextUsage?: ConversationContextUsage | null | undefined;
        onCompact?: unknown;
      }
    | undefined,
): CompactionAvailability {
  if (!control) {
    return { canCompact: false, compacting: false, disabledReason: '开始对话后可压缩上下文' };
  }
  if (control.compacting) {
    return { canCompact: false, compacting: true, disabledReason: '正在压缩上下文…' };
  }
  if (control.autoCompacting) {
    return { canCompact: false, compacting: false, disabledReason: '正在自动压缩上下文…' };
  }
  if (!control.onCompact) {
    return { canCompact: false, compacting: false, disabledReason: '当前暂不支持压缩上下文' };
  }
  if (!control.hasSnapshot) {
    return { canCompact: false, compacting: false, disabledReason: '正在读取会话记录' };
  }
  const fallback = getConversationCompactionState({
    tasks: control.tasks,
    messages: control.messages,
    hasSnapshot: control.hasSnapshot,
    compacting: false,
  });
  if (control.contextUsage != null) {
    return control.contextUsage.canCompact
      ? { canCompact: true, compacting: false, disabledReason: null }
      : {
          canCompact: false,
          compacting: false,
          disabledReason: control.contextUsage.compactDisabledReason || fallback.reason || '当前暂无可压缩的对话历史',
        };
  }
  return {
    canCompact: !fallback.disabled,
    compacting: false,
    disabledReason: fallback.reason,
  };
}

export interface ConversationCompactionPopoverProps {
  tasks: readonly PersonalTask[];
  messages: readonly ConversationMessage[];
  hasSnapshot: boolean;
  compacting: boolean;
  autoCompacting?: boolean | undefined;
  contextUsage?: ConversationContextUsage | null | undefined;
  sessionUsage?: ConversationSessionUsage | undefined;
  onCompact?:
    | ((instruction?: string | null) => Promise<BackendComponents['schemas']['AgentConversationCompaction']>)
    | undefined;
  onPrefillCompact?: (() => void) | undefined;
  buttonSize?: 'icon' | 'icon-sm';
  popoverSide?: 'top' | 'bottom';
  hidePercentOnNarrow?: boolean | undefined;
}

export function ConversationCompactionPopover({
  tasks,
  messages,
  hasSnapshot,
  compacting,
  autoCompacting,
  contextUsage,
  sessionUsage: providedSessionUsage,
  onCompact,
  onPrefillCompact,
  buttonSize = 'icon',
  popoverSide = 'top',
  hidePercentOnNarrow = false,
}: ConversationCompactionPopoverProps) {
  const [open, setOpen] = useState(false);
  const prefillingCompactRef = useRef(false);

  const resolvedAutoCompacting =
    autoCompacting ??
    tasks.some(task => !task.queueDisposition && !isSupersededTask(task) && isTaskAutoCompacting(task));

  const availability = resolveCompactionAvailability({
    tasks,
    messages,
    hasSnapshot,
    compacting,
    autoCompacting: resolvedAutoCompacting,
    contextUsage,
    onCompact,
  });

  const usedTokens = contextUsage?.usedTokens ?? 0;
  const meterMaxTokens = contextUsage && contextUsage.meterMaxTokens > 0 ? contextUsage.meterMaxTokens : 0;
  const breakdown = contextUsage ? buildContextBreakdown(contextUsage) : undefined;
  const sessionUsage = providedSessionUsage ?? summarizeSessionUsage(tasks);
  const promptCache = contextUsage?.promptCache;

  const headerBadge = contextUsage ? (
    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      {contextUsage.estimationMode === 'exact' ? '实测' : '估算'}
    </span>
  ) : undefined;

  const notice =
    contextUsage && (contextUsage.historyOmitted > 0 || contextUsage.lastCompaction) ? (
      <div className="grid gap-1.5 text-left">
        {contextUsage.historyOmitted > 0 && (
          <p
            role="status"
            data-slot="context-omitted-warning"
            className="m-0 rounded-kb-ribbon bg-kb-warning-tint/85 px-2.5 py-1.5 text-left text-[11.5px] leading-4.5 text-kb-warning"
          >
            已有 {contextUsage.historyOmitted} 轮较早对话超出原文窗口，建议 /compact 保留要点
          </p>
        )}
        {contextUsage.lastCompaction && (
          <p className="m-0 text-left text-[11px] leading-4.5 text-muted-foreground">
            上次压缩：涵盖 {contextUsage.lastCompaction.compactedTurns} 轮 · 释放约{' '}
            {formatTokenCount(contextUsage.lastCompaction.savedTokensEstimate)} tokens
          </p>
        )}
      </div>
    ) : undefined;

  const footer = (
    <div className="grid gap-2 text-left">
      <div
        data-slot="session-usage-footer"
        className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t-[0.5px] border-kb-hairline pt-2.5 text-left text-[11px] tabular-nums text-kb-ink-3"
      >
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>模型请求 {sessionUsage.models} 次</span>
          <span aria-hidden="true">·</span>
          <span>工具调用 {sessionUsage.tools} 次</span>
          <span aria-hidden="true">·</span>
          <span>用时 {sessionUsage.duration}</span>
        </span>
        <span>{sessionUsage.taskCount} 次任务</span>
      </div>

      <div className="border-t-[0.5px] border-kb-hairline pt-2">
        {availability.compacting ? (
          <div role="status" className="flex items-center gap-1.5 px-1 py-1 text-left text-[11.5px] text-kb-ink-2">
            <Spinner className="size-3 shrink-0" />
            <span>正在压缩较早上下文…</span>
          </div>
        ) : resolvedAutoCompacting ? (
          <div
            role="status"
            data-slot="context-meter-auto-compacting"
            className="flex items-center gap-1.5 px-1 py-1 text-left text-[11.5px] text-kb-amber"
          >
            <Sparkles
              aria-hidden="true"
              className="size-3 shrink-0 motion-safe:animate-pulse motion-reduce:animate-none"
            />
            <span>正在自动压缩上下文…</span>
          </div>
        ) : availability.canCompact && onPrefillCompact ? (
          <button
            type="button"
            data-slot="context-meter-compact-action"
            onClick={() => {
              prefillingCompactRef.current = true;
              setOpen(false);
              onPrefillCompact();
            }}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-kb-ribbon border-0 bg-transparent px-1.5 py-1.5 text-left text-[11.5px] text-kb-ink-2 transition-colors duration-(--kb-dur-fast) hover:bg-kb-well hover:text-kb-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            <span>输入 /compact 压缩较早上下文</span>
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-kb-ink-3" />
          </button>
        ) : !availability.canCompact ? (
          <p role="status" className="m-0 px-1 py-0.5 text-left text-[11px] leading-4 text-kb-ink-3">
            {availability.disabledReason ?? '当前暂无可压缩的对话历史'}
          </p>
        ) : (
          <p className="m-0 px-1 py-0.5 text-left text-[11px] leading-4 text-kb-ink-3">输入 /compact 压缩较早上下文</p>
        )}
      </div>
    </div>
  );

  return (
    <ContextMeter
      used={usedTokens}
      max={meterMaxTokens}
      breakdown={breakdown}
      compacting={compacting}
      autoCompacting={resolvedAutoCompacting}
      compact={buttonSize === 'icon-sm'}
      hidePercentOnNarrow={hidePercentOnNarrow}
      open={open}
      onOpenChange={setOpen}
      headerBadge={headerBadge}
      summaryText={
        contextUsage
          ? `${formatTokenCount(usedTokens)} / ${formatTokenCount(meterMaxTokens)}`
          : hasSnapshot
            ? '0 / --'
            : '统计中…'
      }
      subtitle={contextUsage ? windowPolicySubtitle(contextUsage) : undefined}
      notice={
        promptCache && promptCache.inputTokens > 0 && promptCache.settledRequests >= 1 ? (
          <>
            <PromptCacheBlock cache={promptCache} />
            {notice}
          </>
        ) : (
          notice
        )
      }
      footer={footer}
      contentClassName="max-w-[calc(100vw-1.5rem)]"
      contentProps={{
        side: popoverSide,
        align: 'end',
        onCloseAutoFocus: event => {
          if (prefillingCompactRef.current) {
            prefillingCompactRef.current = false;
            event.preventDefault();
          }
        },
      }}
    />
  );
}

export { ConversationCompactionPopover as ConversationContextMeter };
