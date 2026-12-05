import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { type ReactNode, useState } from 'react';
import { SubagentGroup, SubagentRow, type SubagentStatus } from '../cuelark/subagent';
import type { PersonalTask } from '../runtime/task-stream';
import {
  type AgentDelegatedTask,
  computeDelegatedBatchDurationMs,
  delegatedErrorShortLabel,
  delegatedStatusShortLabel,
  formatDelegatedDuration,
  formatDelegatedLiveActivity,
  resolveDelegatedCancelReason,
  resolveDelegatedDisplayTitle,
  resolveDelegatedFailureReason,
  useLiveElapsedMs,
} from './delegated-task-meta';

export interface DelegatedTaskListProps {
  taskId?: string | undefined;
  tasks: PersonalTask['delegatedTasks'];
  mode?: 'timeline' | 'details' | undefined;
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

function formatQuietSummaryText(tasks: readonly AgentDelegatedTask[]): { text: string; fullTitle: string } {
  const titles = tasks.map(resolveDelegatedDisplayTitle);
  const fullTitle = `${tasks.length} 个子智能体已完成 · ${titles.join('、')}`;
  if (tasks.length === 1) {
    return { text: `1 个子智能体已完成 · ${titles[0]}`, fullTitle };
  }
  if (tasks.length === 2) {
    return { text: `2 个子智能体已完成 · ${titles[0]}、${titles[1]}`, fullTitle };
  }
  return { text: `${tasks.length} 个子智能体已完成 · ${titles[0]}、${titles[1]} 等`, fullTitle };
}

function buildBatchHeader(
  tasks: readonly AgentDelegatedTask[],
  expanded: boolean,
): { header: ReactNode; headerTitle: string; trailing: string | undefined; quiet: boolean } {
  let runningCount = 0;
  let succeededCount = 0;
  let failedCount = 0;
  let cancelledCount = 0;
  const failedCodes = new Set<NonNullable<AgentDelegatedTask['errorCode']>>();

  for (const task of tasks) {
    if (task.status === 'running') runningCount++;
    else if (task.status === 'succeeded') succeededCount++;
    else if (task.status === 'failed') {
      failedCount++;
      if (task.errorCode) failedCodes.add(task.errorCode);
    } else if (task.status === 'cancelled') cancelledCount++;
  }

  const allSucceeded = tasks.length > 0 && succeededCount === tasks.length;
  const issueLabel =
    failedCount > 0
      ? `${failedCount} ${failedCodes.size === 1 ? delegatedErrorShortLabel([...failedCodes][0]) : '失败'}`
      : null;

  const batchDurationLabel = allSucceeded
    ? (formatDelegatedDuration(computeDelegatedBatchDurationMs(tasks)) ?? undefined)
    : undefined;

  if (allSucceeded && !expanded) {
    const quietSummary = formatQuietSummaryText(tasks);
    return {
      header: quietSummary.text,
      headerTitle: quietSummary.fullTitle,
      trailing: batchDurationLabel,
      quiet: true,
    };
  }

  if (allSucceeded) {
    const label = `${tasks.length} 个子智能体已完成`;
    return {
      header: label,
      headerTitle: label,
      trailing: batchDurationLabel,
      quiet: false,
    };
  }

  if (runningCount === tasks.length) {
    const label = tasks.length === 1 ? '子智能体执行中' : `${tasks.length} 个子智能体并行执行中`;
    return {
      header: label,
      headerTitle: label,
      trailing: undefined,
      quiet: false,
    };
  }

  if (runningCount > 0) {
    const plain = `子智能体 · ${succeededCount}/${tasks.length} 已完成${issueLabel ? ` · ${issueLabel}` : ''}`;
    return {
      header: (
        <>
          <span>
            子智能体 · {succeededCount}/{tasks.length} 已完成
          </span>
          {issueLabel && <span className="text-kb-danger"> · {issueLabel}</span>}
        </>
      ),
      headerTitle: plain,
      trailing: undefined,
      quiet: false,
    };
  }

  const plainParts = [`${tasks.length} 个子智能体`];
  if (succeededCount > 0) plainParts.push(`${succeededCount} 已完成`);
  if (issueLabel) plainParts.push(issueLabel);
  if (cancelledCount > 0) plainParts.push(`${cancelledCount} 已取消`);

  return {
    header: (
      <>
        <span>{tasks.length} 个子智能体</span>
        {succeededCount > 0 && <span> · {succeededCount} 已完成</span>}
        {issueLabel && <span className="text-kb-danger"> · {issueLabel}</span>}
        {cancelledCount > 0 && <span> · {cancelledCount} 已取消</span>}
      </>
    ),
    headerTitle: plainParts.join(' · '),
    trailing: undefined,
    quiet: false,
  };
}

function DelegatedTaskItem({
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

  const displayTitle = resolveDelegatedDisplayTitle(task);
  const statusLabel = delegatedStatusShortLabel(task);
  const elapsedMs = useLiveElapsedMs(running, task.startedAt, task.durationMs);
  const durationLabel = formatDelegatedDuration(elapsedMs, { live: running && Boolean(task.startedAt) }) ?? undefined;

  let iterationMetric: string | undefined;
  if (running) {
    if (
      typeof task.iterationCount === 'number' &&
      (task.iterationCount > 0 || typeof task.maxIterations === 'number')
    ) {
      iterationMetric = `${task.iterationCount}${task.maxIterations ? `/${task.maxIterations}` : ''} 轮`;
    }
  } else if (failed && task.errorCode === 'max_iterations') {
    if (typeof task.iterationCount === 'number' && task.iterationCount > 0) {
      iterationMetric = `${task.iterationCount}${task.maxIterations ? `/${task.maxIterations}` : ''} 轮`;
    }
  } else if (typeof task.iterationCount === 'number' && task.iterationCount > 0) {
    iterationMetric = `${task.iterationCount} 轮`;
  }

  const liveActivity = running ? formatDelegatedLiveActivity(task) : undefined;
  const subtitle = failed
    ? resolveDelegatedFailureReason(task)
    : cancelled
      ? resolveDelegatedCancelReason(task)
      : undefined;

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

  const handleOpen = canOpen && taskId && onOpenDelegatedTask ? () => onOpenDelegatedTask(taskId, task.id) : undefined;

  const triggerAriaLabel = [displayTitle, statusLabel, iterationMetric, durationLabel].filter(Boolean).join('，');

  return (
    <SubagentRow
      title={displayTitle}
      titleTooltip={displayTitle}
      status={mapDelegatedStatus(task.status)}
      isTimeout={isTimeout}
      activity={liveActivity}
      subtitle={subtitle}
      iterationMetric={iterationMetric}
      durationMetric={durationLabel}
      selected={isSelected}
      triggerAriaLabel={triggerAriaLabel}
      onOpen={handleOpen}
      actions={
        (canCancel || canRetry) && (
          <>
            {canCancel && (
              <button
                type="button"
                disabled={cancelling}
                aria-busy={cancelling || undefined}
                aria-label={`停止子任务：${displayTitle}`}
                onClick={event => void handleCancel(event)}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-kb-well/80 px-2.5 text-[11.5px] font-medium text-kb-ink-2 transition-colors duration-(--kb-dur-fast) hover:bg-kb-well hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber disabled:cursor-default disabled:opacity-65 pointer-coarse:min-h-11"
              >
                {cancelling && <Spinner className="size-3" />}
                <span>{cancelling ? '停止中' : '单停'}</span>
              </button>
            )}
            {canRetry && (
              <button
                type="button"
                aria-label={`重试子任务：${displayTitle}`}
                onClick={handleRetry}
                className={cn(
                  'inline-flex h-6 shrink-0 cursor-pointer items-center rounded-full border-0 px-2.5 text-[11.5px] font-medium transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-11',
                  failed
                    ? 'bg-kb-danger-tint/75 text-kb-danger hover:bg-kb-danger-tint'
                    : 'bg-kb-well/80 text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink',
                )}
              >
                重试
              </button>
            )}
          </>
        )
      }
      footer={
        cancelError ? (
          <p role="alert" className="m-0 break-words text-[11.5px] text-kb-danger">
            停止请求尚未确认，请稍后重试。
          </p>
        ) : undefined
      }
    />
  );
}

export function DelegatedTaskList({
  taskId,
  tasks,
  mode = 'timeline',
  activeChildId,
  onOpenDelegatedTask,
  onCancelDelegatedTask,
  onRetryDelegatedTask,
}: DelegatedTaskListProps) {
  const list = tasks ?? [];
  const allSucceeded = list.length > 0 && list.every(task => task.status === 'succeeded');
  const hasActiveSelection = Boolean(activeChildId && list.some(task => task.id === activeChildId));

  const [disclosure, setDisclosure] = useState<{
    taskId: string | undefined;
    prevAllSucceeded: boolean;
    prevHasActiveSelection: boolean;
    manualOpen: boolean | null;
  }>(() => ({
    taskId,
    prevAllSucceeded: allSucceeded,
    prevHasActiveSelection: hasActiveSelection,
    manualOpen: null,
  }));

  let manualOpen = disclosure.manualOpen;
  if (
    disclosure.taskId !== taskId ||
    (!disclosure.prevHasActiveSelection && hasActiveSelection) ||
    (disclosure.prevAllSucceeded && !allSucceeded)
  ) {
    manualOpen = null;
    setDisclosure({
      taskId,
      prevAllSucceeded: allSucceeded,
      prevHasActiveSelection: hasActiveSelection,
      manualOpen: null,
    });
  } else if (disclosure.prevAllSucceeded !== allSucceeded || disclosure.prevHasActiveSelection !== hasActiveSelection) {
    setDisclosure({
      taskId,
      prevAllSucceeded: allSucceeded,
      prevHasActiveSelection: hasActiveSelection,
      manualOpen: disclosure.manualOpen,
    });
  }

  if (!list.length) return null;

  const isDetails = mode === 'details';
  const autoOpen = !allSucceeded || hasActiveSelection;
  const expanded = isDetails ? true : (manualOpen ?? autoOpen);

  const { header, headerTitle, trailing, quiet } = buildBatchHeader(list, expanded);

  return (
    <section aria-label="子任务" className={cn('grid min-w-0 max-w-full grid-cols-1', !isDetails && 'my-1')}>
      <SubagentGroup
        collapsible={!isDetails}
        open={expanded}
        onOpenChange={next =>
          setDisclosure({
            taskId,
            prevAllSucceeded: allSucceeded,
            prevHasActiveSelection: hasActiveSelection,
            manualOpen: next,
          })
        }
        header={header}
        headerTitle={headerTitle}
        trailing={trailing}
        quiet={quiet}
      >
        <ul className="m-0 grid min-w-0 max-w-full grid-cols-1 list-none p-0">
          {list.map((task, index) => (
            <li key={task.id} className="grid min-w-0 max-w-full grid-cols-1">
              {index > 0 && (
                <div aria-hidden="true" data-slot="subagent-divider" className="ms-10 h-[0.5px] bg-kb-hairline" />
              )}
              <DelegatedTaskItem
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
      </SubagentGroup>
    </section>
  );
}
