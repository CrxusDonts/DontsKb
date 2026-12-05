import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useEffect, useId, useRef, useState } from 'react';
import { notify } from '../../../ui/notifications';
import { Button } from '../cuelark/button';
import { ContextMeter, type ContextMeterSlice, formatTokenCount } from '../cuelark/context-meter';
import { Input } from '../cuelark/input';
import type { ConversationMessage, PersonalTask } from '../runtime/task-stream';

const ACTIVE_TASK_STATUSES = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);
const TERMINAL_TASK_STATUSES = new Set(['completed', 'blocked', 'cancelled']);
const MAX_INSTRUCTION_LENGTH = 500;

export type ConversationContextUsage = BackendComponents['schemas']['AgentConversationContextUsage'];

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

function taskTimestamp(task: PersonalTask): number {
  const updated = task.updatedAt ? Date.parse(task.updatedAt) : Number.NaN;
  if (Number.isFinite(updated)) return updated;
  const created = task.createdAt ? Date.parse(task.createdAt) : Number.NaN;
  return Number.isFinite(created) ? created : Number.NaN;
}

function summarizeSessionUsage(tasks: readonly PersonalTask[]): ConversationSessionUsage {
  const totals = tasks.reduce(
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
    taskCount: tasks.length,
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
  return hasTrigger ? `${sourcePrefix} · 约 ${trigger} 自动压缩` : sourcePrefix;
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
  const hasActiveTask = tasks.some(task => !task.queueDisposition && ACTIVE_TASK_STATUSES.has(task.status));
  if (hasActiveTask) {
    return { disabled: true, reason: '当前有任务运行、排队或等待确认，完成后可压缩上下文' };
  }
  const terminalTasks = tasks.filter(task => !task.queueDisposition && TERMINAL_TASK_STATUSES.has(task.status));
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

export interface ConversationCompactionPopoverProps {
  tasks: readonly PersonalTask[];
  messages: readonly ConversationMessage[];
  hasSnapshot: boolean;
  compacting: boolean;
  contextUsage?: ConversationContextUsage | null | undefined;
  sessionUsage?: ConversationSessionUsage | undefined;
  onCompact?:
    | ((instruction?: string | null) => Promise<BackendComponents['schemas']['AgentConversationCompaction']>)
    | undefined;
  buttonSize?: 'icon' | 'icon-sm';
  popoverSide?: 'top' | 'bottom';
  hidePercentOnNarrow?: boolean | undefined;
}

export function ConversationCompactionPopover({
  tasks,
  messages,
  hasSnapshot,
  compacting,
  contextUsage,
  sessionUsage: providedSessionUsage,
  onCompact,
  buttonSize = 'icon',
  popoverSide = 'top',
  hidePercentOnNarrow = false,
}: ConversationCompactionPopoverProps) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const composingRef = useRef(false);
  const mountedRef = useRef(true);
  const inputId = useId();
  const feedbackId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const busy = submitting || compacting;
  const fallbackState = getConversationCompactionState({ tasks, messages, hasSnapshot, compacting: busy });

  let compactionDisabled: boolean;
  let disabledReason: string | null;
  if (busy) {
    compactionDisabled = true;
    disabledReason = '正在压缩上下文…';
  } else if (!onCompact) {
    compactionDisabled = true;
    disabledReason = '当前暂不支持压缩上下文';
  } else if (!hasSnapshot) {
    compactionDisabled = true;
    disabledReason = '正在读取会话记录';
  } else if (contextUsage != null) {
    compactionDisabled = !contextUsage.canCompact;
    disabledReason = contextUsage.canCompact
      ? null
      : (contextUsage.compactDisabledReason || fallbackState.reason || '当前暂无可压缩的对话历史');
  } else {
    compactionDisabled = fallbackState.disabled;
    disabledReason = fallbackState.reason;
  }

  const trimmed = instruction.trim();
  const instructionLength = [...trimmed].length;
  const tooLong = instructionLength > MAX_INSTRUCTION_LENGTH;
  const canSubmit = !busy && !tooLong && !compactionDisabled && Boolean(onCompact);

  const usedTokens = contextUsage?.usedTokens ?? 0;
  const meterMaxTokens = contextUsage && contextUsage.meterMaxTokens > 0 ? contextUsage.meterMaxTokens : 0;
  const breakdown = contextUsage ? buildContextBreakdown(contextUsage) : undefined;
  const sessionUsage = providedSessionUsage ?? summarizeSessionUsage(tasks);
  const showCompactionForm = !compactionDisabled || busy || Boolean(submitError);

  async function submit() {
    if (!canSubmit || submittingRef.current || composingRef.current || !onCompact) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await onCompact(trimmed || null);
      if (!mountedRef.current) return;
      setOpen(false);
      setInstruction('');
      setSubmitError(null);
      notify({
        topic: 'agent-conversation-compaction',
        message:
          result && typeof result.compactedTurns === 'number' && result.compactedTurns > 0
            ? `已压缩较早上下文（涵盖 ${result.compactedTurns} 轮）`
            : '已压缩较早上下文',
        tone: 'success',
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitError(error instanceof Error && error.message ? error.message : '压缩上下文失败，请稍后重试。');
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  const headerBadge = contextUsage ? (
    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      {contextUsage.estimationMode === 'exact' ? '实测' : '估算'}
    </span>
  ) : undefined;

  const notice =
    contextUsage && (contextUsage.historyOmitted > 0 || contextUsage.lastCompaction) ? (
      <div className="grid gap-1.5">
        {contextUsage.historyOmitted > 0 && (
          <p
            role="status"
            data-slot="context-omitted-warning"
            className="m-0 rounded-md bg-kb-warning-tint/80 px-2.5 py-1.5 text-[11.5px] leading-4.5 text-kb-warning"
          >
            已有 {contextUsage.historyOmitted} 轮较早对话超出原文窗口，建议压缩保留要点
          </p>
        )}
        {contextUsage.lastCompaction && (
          <p className="m-0 text-[11px] leading-4.5 text-muted-foreground">
            上次压缩：涵盖 {contextUsage.lastCompaction.compactedTurns} 轮 · 释放约{' '}
            {formatTokenCount(contextUsage.lastCompaction.savedTokensEstimate)} tokens
          </p>
        )}
      </div>
    ) : undefined;

  const footer = (
    <div
      data-slot="session-usage-footer"
      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border pt-2.5 text-[11px] tabular-nums text-muted-foreground"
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
  );

  return (
    <ContextMeter
      used={usedTokens}
      max={meterMaxTokens}
      breakdown={breakdown}
      compact={buttonSize === 'icon-sm'}
      hidePercentOnNarrow={hidePercentOnNarrow}
      open={open}
      onOpenChange={next => {
        if (submittingRef.current || compacting) return;
        if (next) setSubmitError(null);
        setOpen(next);
      }}
      headerBadge={headerBadge}
      summaryText={
        contextUsage
          ? `${formatTokenCount(usedTokens)} / ${formatTokenCount(meterMaxTokens)}`
          : hasSnapshot
            ? '0 / --'
            : '统计中…'
      }
      subtitle={contextUsage ? windowPolicySubtitle(contextUsage) : undefined}
      notice={notice}
      footer={footer}
      contentClassName="max-w-[calc(100vw-1.5rem)]"
      contentProps={{
        side: popoverSide,
        align: 'end',
        onEscapeKeyDown: event => {
          if (submittingRef.current || compacting || composingRef.current || isImeComposing(event)) {
            event.preventDefault();
          }
        },
        onPointerDownOutside: event => {
          if (submittingRef.current || compacting) event.preventDefault();
        },
        onInteractOutside: event => {
          if (submittingRef.current || compacting) event.preventDefault();
        },
      }}
    >
      <div className="border-t border-border pt-3">
        {showCompactionForm ? (
          <form
            className="grid gap-2.5"
            onSubmit={event => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="grid gap-1.5">
              <label htmlFor={inputId} className="text-xs font-medium text-foreground">
                保留重点（可选）
              </label>
              <Input
                id={inputId}
                size="sm"
                value={instruction}
                readOnly={busy}
                placeholder="保留重点（可选），例如：保留接口与架构决策"
                aria-invalid={tooLong || undefined}
                aria-describedby={tooLong || submitError ? feedbackId : undefined}
                onCompositionStart={() => {
                  composingRef.current = true;
                }}
                onCompositionEnd={() => {
                  composingRef.current = false;
                }}
                onKeyDown={event => {
                  if (
                    (composingRef.current || isImeComposing(event)) &&
                    (event.key === 'Enter' || event.key === 'Escape')
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                }}
                onChange={event => {
                  setInstruction(event.target.value);
                  setSubmitError(null);
                }}
              />
              {(tooLong || submitError) && (
                <p id={feedbackId} role="alert" className="m-0 text-xs text-destructive">
                  {tooLong ? `保留重点最多 ${MAX_INSTRUCTION_LENGTH} 字。` : submitError}
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={busy}
                aria-label={busy ? '正在压缩…' : '压缩上下文'}
                disabled={!canSubmit}
              >
                压缩上下文
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p role="status" className="m-0 min-w-0 flex-1 text-[11.5px] leading-4.5 text-muted-foreground">
              {disabledReason ?? '当前暂无可压缩的对话历史'}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled
              aria-description={disabledReason ?? undefined}
            >
              压缩上下文
            </Button>
          </div>
        )}
      </div>
    </ContextMeter>
  );
}

export { ConversationCompactionPopover as ConversationContextMeter };
