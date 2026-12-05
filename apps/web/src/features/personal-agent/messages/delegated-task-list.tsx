import { cn } from '@dontskb/ui/kit/cn';
import { Ban, Check, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../cuelark/button';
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
  const [expanded, setExpanded] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(false);

  const running = task.status === 'running';
  const failed = task.status === 'failed';
  const cancelled = task.status === 'cancelled';
  const succeeded = task.status === 'succeeded';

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

  const previewLine = running
    ? `↳ ${task.currentActivity?.trim() || (task.toolCallCount ? `已调用 ${task.toolCallCount} 次工具…` : '正在执行…')}`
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

  function handleCardClick() {
    if (canOpen && taskId && onOpenDelegatedTask) {
      onOpenDelegatedTask(taskId, task.id);
      return;
    }
    setExpanded(value => !value);
  }

  return (
    <div
      data-delegated-card
      data-status={task.status}
      data-selected={isSelected ? 'true' : undefined}
      className={cn(
        'kb-glass-panel group/subcard relative min-w-0 max-w-full overflow-hidden rounded-kb-tile px-3.5 py-3 transition-all duration-(--kb-dur-fast)',
        isSelected && !failed && 'ring-1 ring-kb-amber/45',
        isSelected && failed && 'bg-kb-danger-tint/45 ring-1 ring-kb-danger/45',
        !isSelected && failed && 'ring-1 ring-kb-danger/25 hover:ring-kb-danger/45',
        !isSelected && !failed && 'hover:bg-kb-well/45',
        isSelected &&
          'before:pointer-events-none before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r-full',
        isSelected && (failed ? 'before:bg-kb-danger' : 'before:bg-kb-amber'),
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <button
          type="button"
          aria-pressed={canOpen ? isSelected : undefined}
          aria-expanded={!canOpen ? expanded : undefined}
          aria-label={`${role}，${statusLabel}，${task.goal}`}
          onClick={handleCardClick}
          className="flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left outline-none after:absolute after:inset-0 after:rounded-kb-tile focus-visible:after:ring-2 focus-visible:after:ring-kb-amber focus-visible:after:ring-inset pointer-coarse:min-h-11"
        >
          <span className="inline-flex h-5 min-w-0 max-w-full items-center rounded-full bg-kb-well px-2 text-[11px] font-medium text-kb-ink-2">
            <span className="truncate">{role}</span>
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 text-xs font-medium',
              running && 'text-kb-amber',
              succeeded && 'text-kb-success',
              failed && 'text-kb-danger',
              cancelled && 'text-kb-ink-2',
            )}
          >
            {running && (
              <span aria-hidden className="relative inline-flex size-1.5 shrink-0 text-kb-amber">
                <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-55 motion-reduce:hidden" />
                <span className="relative size-1.5 rounded-full bg-current" />
              </span>
            )}
            {succeeded && <Check aria-hidden className="size-3.5 shrink-0" />}
            {failed && <X aria-hidden className="size-3.5 shrink-0" />}
            {cancelled && <Ban aria-hidden className="size-3 shrink-0" />}
            <span>{statusLabel}</span>
          </span>
          {isSelected && <span className="sr-only">（当前选中）</span>}
        </button>

        <div className="relative z-10 flex shrink-0 items-center gap-1.5">
          {metricsText && (
            <span className="pointer-events-none font-mono text-[11px] tabular-nums text-kb-fg-muted">
              {metricsText}
            </span>
          )}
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
        </div>
      </div>

      <p
        title={task.goal}
        className="pointer-events-none m-0 mt-1.5 min-w-0 max-w-full truncate text-[13.5px] font-medium leading-snug text-kb-fg"
      >
        {task.goal}
      </p>

      <p
        className={cn(
          'pointer-events-none m-0 mt-1 min-w-0 max-w-full text-xs text-kb-fg-muted',
          !canOpen && expanded && task.summary?.trim()
            ? 'whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed'
            : 'truncate',
          running && 'font-mono text-[11.5px]',
        )}
      >
        {!canOpen && expanded && task.summary?.trim() ? task.summary : previewLine}
      </p>

      {cancelError && (
        <p role="alert" className="relative z-10 m-0 mt-1.5 break-words text-[11px] text-kb-danger">
          停止请求尚未确认，请稍后重试。
        </p>
      )}
    </div>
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
