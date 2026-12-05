import { cn } from '@dontskb/ui/kit/cn';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../cuelark/button';
import { Subagent, type SubagentStatus } from '../cuelark/subagent';
import type { PersonalTask } from '../runtime/task-stream';
import {
  type AgentDelegatedTask,
  delegatedRoleLabel,
  delegatedStatusShortLabel,
  formatDelegatedDuration,
  summarizeDelegatedBatch,
  summarizePreviewLine,
  useLiveElapsedMs,
} from './delegated-task-meta';

export interface DelegatedTaskListProps {
  taskId?: string | undefined;
  tasks: PersonalTask['delegatedTasks'];
  activeChildId?: string | null | undefined;
  onOpenDelegatedTask?: ((taskId: string, childId: string) => void) | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onRetryDelegatedTask?: ((task: AgentDelegatedTask) => void) | undefined;
}

function mapDelegatedStatus(status: AgentDelegatedTask['status']): SubagentStatus {
  switch (status) {
    case 'running':
      return 'running';
    case 'succeeded':
      return 'done';
    case 'failed':
      return 'error';
    case 'cancelled':
      return 'cancelled';
  }
}

function DelegatedTaskCard({
  taskId,
  task,
  isSelected,
  onOpenDelegatedTask,
  onCancelDelegatedTask,
  onRetryDelegatedTask,
}: {
  taskId?: string | undefined;
  task: AgentDelegatedTask;
  isSelected: boolean;
  onOpenDelegatedTask?: ((taskId: string, childId: string) => void) | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onRetryDelegatedTask?: ((task: AgentDelegatedTask) => void) | undefined;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(false);

  const running = task.status === 'running';
  const failed = task.status === 'failed';
  const cancelled = task.status === 'cancelled';
  const isTimeout = failed && task.errorCode === 'timeout';

  const role = delegatedRoleLabel(task);
  const statusLabel = delegatedStatusShortLabel(task);
  const elapsedMs = useLiveElapsedMs(running, task.startedAt, task.durationMs);
  const durationLabel = formatDelegatedDuration(elapsedMs, { live: running && Boolean(task.startedAt) });

  const hasIteration =
    typeof task.iterationCount === 'number' &&
    (task.iterationCount > 0 || (running && typeof task.maxIterations === 'number'));
  const iterationLabel = hasIteration
    ? `${task.iterationCount ?? 0}${task.maxIterations ? `/${task.maxIterations}` : ''} 轮`
    : null;
  const metricsText = [iterationLabel, durationLabel].filter(Boolean).join(' · ');

  const liveActivity = running
    ? `↳ ${task.currentActivity?.trim() || (task.toolCallCount ? `已调用 ${task.toolCallCount} 次工具…` : '正在执行…')}`
    : undefined;

  const previewLine = running
    ? undefined
    : failed
      ? `${task.errorMessage?.trim() || '点击右侧查看诊断'}${isSelected ? ' · 正在右侧查看诊断' : ''}`
      : cancelled
        ? task.errorMessage?.trim() || '已停止该子任务，点击查看已记录轨迹'
        : summarizePreviewLine(task.summary) || '已完成，点击右侧查看全文';

  const canOpen = Boolean(taskId && onOpenDelegatedTask);
  const canCancel = Boolean(running && taskId && onCancelDelegatedTask);
  const canRetry = Boolean((failed || cancelled) && onRetryDelegatedTask);

  async function handleCancel(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (!taskId || !onCancelDelegatedTask || cancelling) return;
    setCancelling(true);
    setCancelError(false);
    try {
      await onCancelDelegatedTask(taskId, task.id);
    } catch {
      setCancelError(true);
    } finally {
      setCancelling(false);
    }
  }

  function handleRetry(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    onRetryDelegatedTask?.(task);
  }

  const handleInspect =
    canOpen && taskId && onOpenDelegatedTask ? () => onOpenDelegatedTask(taskId, task.id) : undefined;
  const detailText = failed || cancelled ? task.errorMessage?.trim() : task.summary?.trim();

  return (
    <Subagent
      data-delegated-card=""
      name={role}
      task={task.goal}
      taskTitle={task.goal}
      status={mapDelegatedStatus(task.status)}
      statusLabel={statusLabel}
      isTimeout={isTimeout}
      activity={liveActivity}
      preview={previewLine}
      metrics={metricsText || undefined}
      selected={isSelected}
      triggerAriaLabel={`${role}，${statusLabel}，${task.goal}`}
      onInspect={handleInspect}
      actions={
        (canCancel || canRetry) && (
          <>
            {canCancel && (
              <Button
                size="xs"
                variant="ghost"
                loading={cancelling}
                aria-label={`停止子任务：${task.goal}`}
                className="h-6 px-2 text-[11.5px] text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg pointer-coarse:min-h-11"
                onClick={event => void handleCancel(event)}
              >
                单停
              </Button>
            )}
            {canRetry && (
              <Button
                size="xs"
                variant="ghost"
                aria-label={`重试子任务：${task.goal}`}
                className={cn(
                  'h-6 px-2 text-[11.5px] pointer-coarse:min-h-11',
                  failed
                    ? 'text-kb-danger hover:bg-kb-danger-tint/70 hover:text-kb-danger'
                    : 'text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg',
                )}
                onClick={handleRetry}
              >
                重试
              </Button>
            )}
          </>
        )
      }
      footer={
        cancelError ? (
          <p role="alert" className="relative z-10 m-0 mt-1.5 break-words text-[11px] text-kb-danger">
            停止请求尚未确认，请稍后重试。
          </p>
        ) : undefined
      }
    >
      {canOpen ? (
        <>
          <p className="m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-medium text-kb-ink">
            {task.goal}
          </p>
          {detailText && (
            <p className="m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-kb-ink-2">
              {detailText}
            </p>
          )}
          <div className="flex min-w-0 items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={handleInspect}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-1 text-xs font-medium text-kb-amber transition-colors hover:bg-kb-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
            >
              <span>在右侧查看完整轨迹与产出</span>
              <ArrowRight aria-hidden className="size-3" />
            </button>
          </div>
        </>
      ) : null}
    </Subagent>
  );
}

export function DelegatedTaskList({
  taskId,
  tasks,
  activeChildId,
  onOpenDelegatedTask,
  onCancelDelegatedTask,
  onRetryDelegatedTask,
}: DelegatedTaskListProps) {
  if (!tasks?.length) return null;
  const hasRunning = tasks.some(task => task.status === 'running');
  const stats = summarizeDelegatedBatch(tasks);

  return (
    <section aria-label="子任务" className="my-3 grid min-w-0 max-w-full grid-cols-1 gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-kb-fg-muted">
        <h3 className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium text-kb-fg-muted">
          <span>子任务 · {tasks.length} 项</span>
          {stats && <span className="font-normal text-kb-fg-faint">· {stats}</span>}
        </h3>
        {(hasRunning || tasks.length > 1) && (
          <span className="shrink-0 text-[11px] text-kb-fg-faint">{hasRunning ? '并行执行中' : '并行委派'}</span>
        )}
      </div>
      <ul className="m-0 grid min-w-0 max-w-full grid-cols-1 list-none gap-2 p-0">
        {tasks.map(task => (
          <li key={task.id} className="min-w-0">
            <DelegatedTaskCard
              taskId={taskId}
              task={task}
              isSelected={Boolean(activeChildId && activeChildId === task.id)}
              onOpenDelegatedTask={onOpenDelegatedTask}
              onCancelDelegatedTask={onCancelDelegatedTask}
              onRetryDelegatedTask={onRetryDelegatedTask}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
