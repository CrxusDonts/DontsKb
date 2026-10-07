import { AgentTaskList } from '@dontskb/ui/agent-task';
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
export function AgentTaskSummary({ task }: { task: Task }) {
  return (
    <div className="agent-task-summary shrink-0 border-b border-subtle px-4 py-2 text-xs" role="status">
      <span className="text-muted">{labels[task.status]}</span>
      <p className="m-0 mt-1 line-clamp-1 leading-5">{task.goal}</p>
    </div>
  );
}
export function AgentTaskPlan({
  task,
  artifacts,
  busy,
  onResume,
  onRefresh,
}: {
  task: Task;
  artifacts: Artifact[];
  busy: boolean;
  onResume?: (() => void) | undefined;
  onRefresh?: (() => void) | undefined;
}) {
  const check = task.check as { status?: string; feedback?: string } | undefined;
  if (!task.structured && !task.progress.length && task.status !== 'blocked') return null;
  return (
    <section className="agent-task-progress mb-5 text-xs">
      <AgentTaskList
        title={`任务计划 · ${labels[task.status]}`}
        items={task.progress.map(step => ({
          id: step.id,
          title: step.label,
          status: step.status === 'in_progress' ? 'in-progress' : step.status,
          detail: step.detail,
        }))}
        collapseOnComplete={false}
        defaultOpen={false}
      />
      {artifacts.length ? <p className="text-muted">已保存 {artifacts.length} 份任务材料</p> : null}
      {check?.status === 'incomplete' && check.feedback ? <p className="text-danger">{check.feedback}</p> : null}
      {task.status === 'blocked' ? (
        <Button variant="ghost" disabled={busy || !onResume} onClick={onResume}>
          继续处理
        </Button>
      ) : null}
      {task.status === 'blocked' && !onResume && onRefresh ? (
        <p className="text-muted">
          正在读取此任务的运行信息。
          <Button variant="ghost" disabled={busy} onClick={onRefresh}>
            刷新运行信息
          </Button>
        </p>
      ) : null}
    </section>
  );
}
