import { CheckCircleIcon, CircleIcon, SpinnerGapIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { Button } from '../../ui/button';
import type { AgentSnapshot } from './agent-types';

type Task = AgentSnapshot['tasks'][number];
type Artifact = AgentSnapshot['artifacts'][number];

const labels: Record<Task['status'], string> = {
  active: '正在处理',
  waiting_input: '等待补充',
  waiting_confirmation: '等待确认',
  completed: '已完成',
  blocked: '需要处理',
  cancelled: '已取消',
};

function StepIcon({ status }: { status: Task['progress'][number]['status'] }) {
  if (status === 'completed') return <CheckCircleIcon weight="fill" aria-hidden />;
  if (status === 'in_progress') return <SpinnerGapIcon className="animate-spin" aria-hidden />;
  if (status === 'blocked') return <WarningCircleIcon weight="fill" aria-hidden />;
  return <CircleIcon aria-hidden />;
}

export function AgentTaskProgress({
  task,
  artifacts,
  busy,
  onResume,
}: {
  task: Task;
  artifacts: Artifact[];
  busy: boolean;
  onResume?: (() => void) | undefined;
}) {
  if (!task.structured && !task.progress.length && task.status !== 'blocked') return null;
  const check = task.check as { status?: string; feedback?: string } | undefined;
  return (
    <details
      className="agent-task-progress mx-4 mt-3 shrink-0 rounded-xl border border-subtle bg-panel/70 px-3 py-2"
      open={task.status === 'active' || task.status === 'blocked'}
    >
      <summary className="cursor-pointer list-none text-xs font-medium text-muted">
        <span className="flex items-center justify-between gap-3">
          <span>{labels[task.status]}</span>
          <span>
            {task.progress.filter(step => step.status === 'completed').length}/{task.progress.length || 1}
          </span>
        </span>
      </summary>
      <div className="pt-2 text-xs">
        <p className="line-clamp-2 text-foreground">{task.goal}</p>
        {task.progress.length ? (
          <ol className="mt-2 space-y-1.5" aria-label="任务进度">
            {task.progress.map(step => (
              <li key={step.id} className="flex gap-2 text-muted" data-status={step.status}>
                <StepIcon status={step.status} />
                <span>
                  <span className="text-foreground">{step.label}</span>
                  {step.detail ? ` · ${step.detail}` : ''}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
        {artifacts.length ? <p className="mt-2 text-muted">已保存 {artifacts.length} 份任务材料</p> : null}
        {check?.status === 'incomplete' && check.feedback ? <p className="mt-2 text-danger">{check.feedback}</p> : null}
        {task.status === 'blocked' && onResume ? (
          <Button className="mt-2" size="sm" variant="ghost" disabled={busy} onClick={onResume}>
            继续处理
          </Button>
        ) : null}
      </div>
    </details>
  );
}
