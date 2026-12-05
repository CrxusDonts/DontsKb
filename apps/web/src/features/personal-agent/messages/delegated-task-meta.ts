import type { BackendComponents } from '@dontskb/api-client';
import { useEffect, useState } from 'react';
import { TOOL_DISPLAY_LABELS } from './task-progress';

export type AgentDelegatedTask = BackendComponents['schemas']['AgentDelegatedTask'];
export type AgentDelegatedTaskDetail = BackendComponents['schemas']['AgentDelegatedTaskDetail'];
export type AgentDelegatedTaskStep = BackendComponents['schemas']['AgentDelegatedTaskStep'];
export type AgentDelegatedTaskMaterial = BackendComponents['schemas']['AgentDelegatedTaskMaterial'];

const ERROR_SHORT_LABELS: Record<NonNullable<AgentDelegatedTask['errorCode']>, string> = {
  timeout: '超时',
  max_iterations: '轮次上限',
  budget_exhausted: '预算不足',
  model_gate_timeout: '排队超时',
  model_error: '模型异常',
  empty_result: '无有效产出',
  cancelled_by_user: '已取消',
  parent_cancelled: '已取消',
  internal_error: '执行异常',
};

export function delegatedRoleLabel(task: Pick<AgentDelegatedTask, 'role'>): string {
  const role = task.role?.trim();
  return role || '子任务';
}

export function delegatedErrorShortLabel(code?: AgentDelegatedTask['errorCode']): string {
  if (!code) return '失败';
  return ERROR_SHORT_LABELS[code] ?? '失败';
}

export function delegatedStatusShortLabel(task: Pick<AgentDelegatedTask, 'status' | 'errorCode'>): string {
  switch (task.status) {
    case 'running':
      return '运行中';
    case 'succeeded':
      return '已完成';
    case 'cancelled':
      return '已取消';
    case 'failed':
      return delegatedErrorShortLabel(task.errorCode);
  }
}

export function delegatedErrorBannerTitle(
  task: Pick<AgentDelegatedTask, 'status' | 'errorCode' | 'durationMs' | 'maxIterations'>,
): string {
  if (task.status === 'cancelled') {
    return task.errorCode === 'parent_cancelled' ? '父任务已停止，该子任务随之终止' : '已手动停止此子任务';
  }
  switch (task.errorCode) {
    case 'timeout': {
      const sec =
        task.durationMs != null && task.durationMs > 0 ? Math.max(1, Math.round(task.durationMs / 1000)) : null;
      return sec != null ? `执行超时（达到 ${sec} 秒上限）` : '执行超时';
    }
    case 'max_iterations':
      return task.maxIterations ? `达到迭代轮次上限（${task.maxIterations} 轮）` : '达到迭代轮次上限';
    case 'budget_exhausted':
      return '任务执行预算已用尽';
    case 'model_gate_timeout':
      return '模型排队等待超时';
    case 'model_error':
      return '模型响应异常';
    case 'empty_result':
      return '子任务未返回有效产出';
    case 'internal_error':
      return '子任务执行异常';
    default:
      return '子任务执行失败';
  }
}

export function formatDelegatedDuration(ms?: number | null, options?: { live?: boolean | undefined }): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (options?.live) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 600) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  if (ms < 100) return `${Math.round(ms)}ms`;
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 600) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatStepDuration(ms?: number | null): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 100) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function useLiveElapsedMs(
  running: boolean,
  startedAt?: string | null,
  durationMs?: number | null,
): number | null {
  const startMs = startedAt ? Date.parse(startedAt) : Number.NaN;
  const canTick = running && !Number.isNaN(startMs);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!canTick) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [canTick, startMs]);

  if (canTick) return Math.max(0, now - startMs);
  return durationMs ?? null;
}

export function summarizeDelegatedBatch(tasks: AgentDelegatedTask[]): string {
  let running = 0;
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  const failedCodes = new Set<string>();

  for (const task of tasks) {
    if (task.status === 'running') running++;
    else if (task.status === 'succeeded') succeeded++;
    else if (task.status === 'failed') {
      failed++;
      if (task.errorCode) failedCodes.add(task.errorCode);
    } else if (task.status === 'cancelled') cancelled++;
  }

  const parts: string[] = [];
  if (running > 0) parts.push(`${running} 运行中`);
  if (succeeded > 0) parts.push(`${succeeded} 已完成`);
  if (failed > 0) {
    const singleCode =
      failedCodes.size === 1 ? ([...failedCodes][0] as NonNullable<AgentDelegatedTask['errorCode']>) : undefined;
    parts.push(`${failed} ${singleCode ? delegatedErrorShortLabel(singleCode) : '失败'}`);
  }
  if (cancelled > 0) parts.push(`${cancelled} 已取消`);
  return parts.join(' · ');
}

export function summarizePreviewLine(text?: string | null): string | null {
  if (!text) return null;
  const cleaned = text
    .split(/\r?\n/)
    .map(line =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .trim(),
    )
    .filter(Boolean)
    .join(' ');
  return cleaned || null;
}

const GENERIC_ROLE_PLACEHOLDERS = new Set(['子任务', 'subagent', 'default', 'task']);

const PAREN_INTERNAL_ID_RE =
  /[（(]\s*(?:材料\s*ID|文档\s*ID|material[_\s]?id|document[_\s]?id|task[_\s]?id|id)\s*[:：][^）)]*(?:[）)]|$)/gi;

const STANDALONE_UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

const LEADING_BLOCK_PREFIX_RE = /^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)/;

const LEADING_TOOL_PROMPT_RE = /^请(?:先)?(?:用|使用|调用)\s*[a-z][a-z0-9_]{2,}\s*/i;

const ACTIVITY_TOOL_ID_RE = /^([a-z][a-z0-9_]+)(?:\s*([·:：—–-])\s*(.*))?$/;

export function sanitizeDelegatedSnippet(raw?: string | null): string | null {
  if (!raw) return null;

  // 1. Whitespace folding
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  // 2. Strip Markdown images and links (including truncated unclosed URLs) in linear time
  text = text.replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, '$1');

  // 3. Strip parenthesized internal IDs / UUIDs (including truncated unclosed fragments) and bare UUIDs
  text = text.replace(PAREN_INTERNAL_ID_RE, '');
  text = text.replace(STANDALONE_UUID_RE, '');

  // 4. Strip Markdown block-level prefixes and inline emphasis / code / orphan truncation markers
  let prev = '';
  while (prev !== text) {
    prev = text;
    text = text.replace(LEADING_BLOCK_PREFIX_RE, '').trimStart();
  }
  text = text.replace(/`([^`]*)`/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/~~([^~]+)~~/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, (match, inner: string) =>
    inner.trim() === inner && inner.length > 0 ? inner : match,
  );
  text = text.replace(/\*\*|__|~~|`/g, '');

  // 5. Final cleanup: empty parens, collapsed whitespace, trailing dangling separators
  text = text.replace(/[（(]\s*[）)]/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  text = text.replace(/[\s·：:，,]+$/, '').trim();

  return text || null;
}

export function resolveDelegatedDisplayTitle(task: Pick<AgentDelegatedTask, 'role' | 'goal'>): string {
  const rawRole = task.role?.trim() ?? '';
  if (rawRole && !GENERIC_ROLE_PLACEHOLDERS.has(rawRole.toLowerCase())) {
    return sanitizeDelegatedSnippet(rawRole) ?? rawRole;
  }
  const cleanedGoal = (sanitizeDelegatedSnippet(task.goal) ?? '').replace(LEADING_TOOL_PROMPT_RE, '').trim();
  return cleanedGoal || '子任务';
}

export function formatDelegatedLiveActivity(
  task: Pick<AgentDelegatedTask, 'currentActivity' | 'toolCallCount'>,
): string {
  const raw = task.currentActivity?.trim();
  if (raw) {
    let normalized = raw;
    const match = ACTIVITY_TOOL_ID_RE.exec(raw);
    if (match) {
      const toolId = match[1]!;
      const mapped = TOOL_DISPLAY_LABELS[toolId];
      if (mapped) {
        const sep = match[2];
        const rest = match[3]?.trim();
        if (rest) {
          normalized = sep === ':' || sep === '：' ? `${mapped}：${rest}` : `${mapped} ${sep} ${rest}`;
        } else {
          normalized = mapped;
        }
      }
    }
    const cleaned = sanitizeDelegatedSnippet(normalized);
    if (cleaned) return cleaned;
  }
  return typeof task.toolCallCount === 'number' && task.toolCallCount > 0
    ? `已调用 ${task.toolCallCount} 次工具…`
    : '正在执行…';
}

export function computeDelegatedBatchDurationMs(
  tasks: readonly Pick<AgentDelegatedTask, 'startedAt' | 'finishedAt' | 'durationMs' | 'status'>[],
  nowMs = Date.now(),
): number | null {
  if (!tasks.length) return null;

  let minStart = Number.POSITIVE_INFINITY;
  let maxEnd = Number.NEGATIVE_INFINITY;

  for (const task of tasks) {
    const start = task.startedAt ? Date.parse(task.startedAt) : Number.NaN;
    if (Number.isNaN(start)) continue;
    if (start < minStart) minStart = start;

    let end = Number.NaN;
    if (task.finishedAt) {
      end = Date.parse(task.finishedAt);
    } else if (task.status === 'running') {
      end = nowMs;
    } else if (typeof task.durationMs === 'number' && Number.isFinite(task.durationMs) && task.durationMs >= 0) {
      end = start + task.durationMs;
    }

    if (!Number.isNaN(end) && end > maxEnd) {
      maxEnd = end;
    }
  }

  if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart) {
    return maxEnd - minStart;
  }

  let maxDuration: number | null = null;
  for (const task of tasks) {
    if (typeof task.durationMs === 'number' && Number.isFinite(task.durationMs) && task.durationMs >= 0) {
      maxDuration = maxDuration === null ? task.durationMs : Math.max(maxDuration, task.durationMs);
    }
  }
  return maxDuration;
}

export function resolveDelegatedFailureReason(
  task: Pick<AgentDelegatedTask, 'status' | 'errorCode' | 'errorMessage' | 'durationMs' | 'maxIterations'>,
): string {
  const shortLabel = task.errorCode ? delegatedErrorShortLabel(task.errorCode) : '执行失败';
  const prefix = shortLabel === '超时' ? '执行超时' : shortLabel === '失败' ? '执行失败' : shortLabel;
  const cleanedMsg = sanitizeDelegatedSnippet(task.errorMessage);
  if (cleanedMsg) {
    if (cleanedMsg.startsWith(prefix) || cleanedMsg.startsWith(shortLabel)) {
      return cleanedMsg;
    }
    return `${prefix} · ${cleanedMsg}`;
  }
  return delegatedErrorBannerTitle(task);
}

export function resolveDelegatedCancelReason(task: Pick<AgentDelegatedTask, 'errorCode' | 'errorMessage'>): string {
  const cleanedMsg = sanitizeDelegatedSnippet(task.errorMessage);
  if (cleanedMsg) return cleanedMsg;
  return task.errorCode === 'parent_cancelled' ? '父任务已停止，此子任务随之结束' : '已手动停止';
}

export function buildRetryDelegatedPrompt(task: Pick<AgentDelegatedTask, 'role' | 'goal'>): string {
  const role = delegatedRoleLabel(task);
  return `请重新委派「${role}」子任务，目标：${task.goal}。如已有冻结材料可直接复用。`;
}

export function buildAdjustDelegatedPrompt(task: Pick<AgentDelegatedTask, 'role' | 'goal'>): string {
  const role = delegatedRoleLabel(task);
  return `请调整「${role}」子任务的要求后重新委派（原目标：${task.goal}）：`;
}

export function buildFollowUpDelegatedPrompt(task: Pick<AgentDelegatedTask, 'role' | 'goal'>): string {
  const role = delegatedRoleLabel(task);
  return `基于「${role}」子任务的结果（${task.goal}），继续分析：`;
}

export function computeAfterStep(steps: AgentDelegatedTaskStep[]): number {
  if (!steps.length) return 0;
  let minRunningStepNo = Number.POSITIVE_INFINITY;
  let maxStepNo = 0;
  for (const step of steps) {
    if (step.stepNo > maxStepNo) maxStepNo = step.stepNo;
    if (step.status === 'running' && step.stepNo < minRunningStepNo) {
      minRunningStepNo = step.stepNo;
    }
  }
  if (Number.isFinite(minRunningStepNo)) {
    return Math.max(0, minRunningStepNo - 1);
  }
  return maxStepNo;
}

export function mergeDelegatedSteps(
  existing: AgentDelegatedTaskStep[],
  incoming: AgentDelegatedTaskStep[],
): AgentDelegatedTaskStep[] {
  if (!incoming.length) return existing;
  const byStepNo = new Map<number, AgentDelegatedTaskStep>();
  for (const step of existing) byStepNo.set(step.stepNo, step);
  for (const step of incoming) byStepNo.set(step.stepNo, step);
  return [...byStepNo.values()].sort((a, b) => a.stepNo - b.stepNo);
}
