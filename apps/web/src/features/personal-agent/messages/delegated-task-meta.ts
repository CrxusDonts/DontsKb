import type { BackendComponents } from '@dontskb/api-client';
import { useEffect, useState } from 'react';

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

export function delegatedErrorBannerTitle(task: Pick<AgentDelegatedTask, 'status' | 'errorCode' | 'durationMs' | 'maxIterations'>): string {
  if (task.status === 'cancelled') {
    return task.errorCode === 'parent_cancelled' ? '父任务已停止，该子任务随之终止' : '已手动停止此子任务';
  }
  switch (task.errorCode) {
    case 'timeout': {
      const sec = task.durationMs != null && task.durationMs > 0 ? Math.max(1, Math.round(task.durationMs / 1000)) : null;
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

export function formatDelegatedDuration(
  ms?: number | null,
  options?: { live?: boolean | undefined },
): string | null {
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
      failedCodes.size === 1
        ? ([...failedCodes][0] as NonNullable<AgentDelegatedTask['errorCode']>)
        : undefined;
    parts.push(`${failed} ${singleCode ? delegatedErrorShortLabel(singleCode) : '失败'}`);
  }
  if (cancelled > 0) parts.push(`${cancelled} 已取消`);
  return parts.join(' · ');
}

export function summarizePreviewLine(text?: string | null): string | null {
  if (!text) return null;
  const cleaned = text
    .split(/\r?\n/)
    .map(line => line.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '').trim())
    .filter(Boolean)
    .join(' ');
  return cleaned || null;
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
