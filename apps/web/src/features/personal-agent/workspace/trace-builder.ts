import type { TraceSpan } from '../cuelark/trace-waterfall';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  delegatedRoleLabel,
} from '../messages/delegated-task-meta';
import { type ExecutionItem, isExecutionFailure } from '../messages/execution-item';
import { toolDisplayLabel } from '../messages/task-progress';
import type { PersonalTask } from '../runtime/task-stream';

export type TraceSpanMeta =
  | { kind: 'task'; taskId: string }
  | { kind: 'execution_item'; taskId: string; itemId: string; workspacePath?: string | undefined }
  | { kind: 'subagent'; taskId: string; childId: string; traceVersion: number; hasLoadedSteps: boolean }
  | { kind: 'subagent_step'; taskId: string; childId: string; stepNo: number };

export type AgentTraceSpan = TraceSpan<TraceSpanMeta>;

export interface BuildTaskTraceParams {
  task: PersonalTask;
  executionItems: readonly ExecutionItem[];
  delegatedDetails?: Record<string, AgentDelegatedTaskDetail> | undefined;
  loadingChildIds?: ReadonlySet<string> | undefined;
  nowMs?: number | undefined;
}

export interface BuiltTaskTrace {
  spans: AgentTraceSpan[];
  t0Ms: number | null;
  hasRunning: boolean;
  modelAttempts: number;
  toolAttempts: number;
  totalTokens: number | undefined;
}

function parseMs(iso?: string | null): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

function truncateGoal(text: string | null | undefined, maxChars = 28): string {
  const trimmed = text?.trim();
  if (!trimmed) return '主任务';
  const chars = Array.from(trimmed);
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}…` : trimmed;
}

function buildStepSpans(
  taskId: string,
  child: AgentDelegatedTask,
  childStartSec: number,
  t0Ms: number,
  detail: AgentDelegatedTaskDetail | undefined,
): AgentTraceSpan[] | undefined {
  if (!detail?.steps.length) return undefined;
  const sorted = [...detail.steps].sort((a, b) => a.stepNo - b.stepNo);
  return sorted.map(step => {
    const stepStartMs = parseMs(step.startedAt);
    const startSec = stepStartMs != null ? Math.max(childStartSec, (stepStartMs - t0Ms) / 1000) : childStartSec;
    let endSec: number | undefined;
    if (step.status !== 'running') {
      const stepEndMs = parseMs(step.finishedAt);
      if (stepEndMs != null) {
        endSec = Math.max(startSec + 0.05, (stepEndMs - t0Ms) / 1000);
      } else {
        endSec = startSec + Math.max(0.05, (step.durationMs ?? 0) / 1000);
      }
    }
    const kind = step.kind === 'thinking' ? 'llm' : 'tool';
    const isError = step.kind === 'error' || step.status === 'failed';
    const isCancelled = step.status === 'cancelled';
    return {
      id: `step:${child.id}:${step.id || step.stepNo}`,
      name: step.title?.trim() || (step.kind === 'thinking' ? '思考摘要' : '步骤'),
      subtitle: step.detailSummary?.trim() || undefined,
      kind,
      start: startSec,
      end: endSec,
      error: isError,
      cancelled: isCancelled,
      meta: { kind: 'subagent_step', taskId, childId: child.id, stepNo: step.stepNo },
    };
  });
}

export function buildTaskTraceSpans({
  task,
  executionItems,
  delegatedDetails,
  loadingChildIds,
  nowMs = Date.now(),
}: BuildTaskTraceParams): BuiltTaskTrace {
  const hasAnswer = Boolean(task.answer?.trim());
  const filteredItems = executionItems.filter(item => item.status !== 'final_candidate' || !hasAnswer);
  const delegatedTasks = task.delegatedTasks ?? [];

  const modelAttempts = task.executionUsage?.modelAttempts ?? task.modelRequests ?? 0;
  const toolAttempts = task.executionUsage?.toolAttempts ?? task.toolCalls ?? 0;
  const inputTokens = task.executionUsage?.inputTokens;
  const outputTokens = task.executionUsage?.outputTokensUsed;
  const rawTokenSum =
    typeof inputTokens === 'number' || typeof outputTokens === 'number'
      ? (typeof inputTokens === 'number' ? inputTokens : 0) + (typeof outputTokens === 'number' ? outputTokens : 0)
      : undefined;
  const totalTokens = rawTokenSum && rawTokenSum > 0 ? rawTokenSum : undefined;

  if (filteredItems.length === 0 && delegatedTasks.length === 0) {
    return {
      spans: [],
      t0Ms: null,
      hasRunning: false,
      modelAttempts,
      toolAttempts,
      totalTokens,
    };
  }

  // Compute earliest valid timestamp t0 across task.createdAt, executionItems, and delegatedTasks
  const timestamps: number[] = [];
  const taskCreatedMs = parseMs(task.createdAt);
  if (taskCreatedMs != null) timestamps.push(taskCreatedMs);
  for (const item of filteredItems) {
    const ms = parseMs(item.startedAt);
    if (ms != null) timestamps.push(ms);
  }
  for (const child of delegatedTasks) {
    const ms = parseMs(child.startedAt);
    if (ms != null) timestamps.push(ms);
  }
  const t0Ms = timestamps.length > 0 ? Math.min(...timestamps) : 0;

  // Level 1a: Execution items
  const delegateToolSpans: { span: AgentTraceSpan; item: ExecutionItem }[] = [];
  const level1Spans: AgentTraceSpan[] = [];

  for (const item of filteredItems) {
    const startMs = parseMs(item.startedAt);
    const startSec = startMs != null ? Math.max(0, (startMs - t0Ms) / 1000) : 0;
    let endSec: number | undefined;
    if (item.status !== 'running') {
      const endMs = parseMs(item.finishedAt);
      if (endMs != null) {
        endSec = Math.max(startSec + 0.05, (endMs - t0Ms) / 1000);
      } else {
        endSec = startSec + Math.max(0.05, (item.durationMillis ?? 0) / 1000);
      }
    }
    const kind = item.kind === 'message' ? 'llm' : 'tool';
    const name =
      item.kind === 'message'
        ? '模型输出'
        : item.kind === 'compaction'
          ? '自动压缩上下文'
          : toolDisplayLabel(item.name, item.displayLabel);

    const span: AgentTraceSpan = {
      id: `item:${item.id}`,
      name,
      subtitle: item.preview?.trim() || undefined,
      kind,
      start: startSec,
      end: endSec,
      error: isExecutionFailure(item.status),
      meta: {
        kind: 'execution_item',
        taskId: task.id,
        itemId: item.id,
        workspacePath: item.workspacePath ?? undefined,
      },
    };
    level1Spans.push(span);
    if (item.kind === 'tool' && item.name === 'delegate_tasks') {
      delegateToolSpans.push({ span, item });
    }
  }

  // Level 1b + Level 2: Delegated subagents (auto-nested under matching delegate_tasks [start-2s, end+2s] window)
  for (const child of delegatedTasks) {
    const startMs = parseMs(child.startedAt);
    const startSec = startMs != null ? Math.max(0, (startMs - t0Ms) / 1000) : 0;
    let endSec: number | undefined;
    if (child.status !== 'running') {
      const endMs = parseMs(child.finishedAt);
      if (endMs != null) {
        endSec = Math.max(startSec + 0.1, (endMs - t0Ms) / 1000);
      } else {
        endSec = child.durationMs != null ? startSec + Math.max(0.1, child.durationMs / 1000) : startSec + 0.1;
      }
    }

    const detail = delegatedDetails?.[child.id];
    const stepSpans = buildStepSpans(task.id, child, startSec, t0Ms, detail);
    const hasLoadedSteps = Boolean(detail);
    const traceVersion = child.traceVersion ?? 0;
    const role = delegatedRoleLabel(child);
    const name = role !== '子任务' ? role : truncateGoal(child.goal, 22);

    const childSpan: AgentTraceSpan = {
      id: `subagent:${child.id}`,
      name,
      subtitle: truncateGoal(child.goal, 48),
      kind: 'agent',
      start: startSec,
      end: endSec,
      error: child.status === 'failed',
      cancelled: child.status === 'cancelled',
      isTimeout: child.status === 'failed' && child.errorCode === 'timeout',
      expandable: traceVersion > 0 && !hasLoadedSteps,
      loadingChildren: loadingChildIds?.has(child.id) ?? false,
      children: stepSpans,
      meta: {
        kind: 'subagent',
        taskId: task.id,
        childId: child.id,
        traceVersion,
        hasLoadedSteps,
      },
    };

    const parentDelegate = delegateToolSpans.find(({ span }) => {
      const windowStart = span.start - 2;
      const windowEnd = span.end !== undefined ? span.end + 2 : Number.POSITIVE_INFINITY;
      return startSec >= windowStart && startSec <= windowEnd;
    });

    if (parentDelegate) {
      if (!parentDelegate.span.children) parentDelegate.span.children = [];
      parentDelegate.span.children.push(childSpan);
    } else {
      level1Spans.push(childSpan);
    }
  }

  // Sort level 1 & nested children chronologically
  level1Spans.sort((a, b) => a.start - b.start);
  for (const { span } of delegateToolSpans) {
    span.children?.sort((a, b) => a.start - b.start);
  }

  // Compute max observed child end for Root span
  let maxChildEnd = 0;
  let hasRunningChild = false;
  const walkEnd = (list: readonly AgentTraceSpan[]) => {
    for (const s of list) {
      if (s.end === undefined) hasRunningChild = true;
      else if (s.end > maxChildEnd) maxChildEnd = s.end;
      if (s.start > maxChildEnd) maxChildEnd = s.start;
      if (s.children?.length) walkEnd(s.children);
    }
  };
  walkEnd(level1Spans);

  const taskRunning = task.status === 'running' || task.status === 'stopping';
  const activeSec = (task.activeMillis ?? 0) / 1000;
  const rootEndSec = taskRunning ? undefined : Math.max(maxChildEnd, activeSec, 0.1);
  const wallSec = rootEndSec ?? Math.max(maxChildEnd, (nowMs - t0Ms) / 1000, activeSec);
  const rootTooltipDetail =
    activeSec > 0 && wallSec - activeSec > Math.max(5, activeSec * 0.35)
      ? `墙钟 ${wallSec.toFixed(1)}s · 主动执行 ${activeSec.toFixed(1)}s`
      : undefined;

  const rootSpan: AgentTraceSpan = {
    id: `task:${task.id}`,
    name: truncateGoal(task.goal, 28),
    kind: 'agent',
    start: 0,
    end: rootEndSec,
    tokens: totalTokens,
    tooltipDetail: rootTooltipDetail,
    meta: { kind: 'task', taskId: task.id },
    children: level1Spans,
  };

  return {
    spans: [rootSpan],
    t0Ms,
    hasRunning: taskRunning || hasRunningChild,
    modelAttempts,
    toolAttempts,
    totalTokens,
  };
}
