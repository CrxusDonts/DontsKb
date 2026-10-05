import { CaretDownIcon, CheckCircleIcon, CircleIcon, WarningCircleIcon } from '@phosphor-icons/react';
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
  if (status === 'in_progress') return <CircleIcon weight="fill" aria-hidden />;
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
      className="agent-task-progress group mx-4 mt-3 min-w-0 shrink-0 rounded-lg border border-subtle bg-panel/60 px-3 py-2.5"
      open={task.status === 'blocked' || undefined}
    >
      <summary className="cursor-pointer list-none text-xs font-medium text-muted">
        <span className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <span className="agent-run-status-dot" aria-hidden="true" />
            {labels[task.status]}
          </span>
          <span className="flex items-center gap-2">
            {task.progress.filter(step => step.status === 'completed').length}/{task.progress.length || 1}
            <CaretDownIcon size={12} className="group-open:rotate-180" aria-hidden="true" />
          </span>
        </span>
        <span className="mt-1 block truncate font-normal text-foreground">{task.goal}</span>
      </summary>
      <div className="pt-2 text-xs">
        <p className="my-2 leading-relaxed text-foreground">{task.goal}</p>
        {task.progress.length ? (
          <ol className="m-0 list-none space-y-2 p-0" aria-label="任务进度">
            {task.progress.map(step => (
              <li
                key={step.id}
                className="flex gap-2 text-muted data-[status=in_progress]:text-accent data-[status=completed]:text-accent [&>svg]:mt-0.5 [&>svg]:shrink-0"
                data-status={step.status}
              >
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
