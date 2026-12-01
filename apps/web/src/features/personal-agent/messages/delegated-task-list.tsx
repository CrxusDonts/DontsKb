import type { PersonalTask } from '../runtime/task-stream';

type DelegatedTask = NonNullable<PersonalTask['delegatedTasks']>[number];

const statusLabels = {
  running: { label: '运行中', color: 'text-kb-primary' },
  succeeded: { label: '已完成', color: 'text-kb-success' },
  failed: { label: '失败', color: 'text-kb-danger' },
  cancelled: { label: '已取消', color: 'text-kb-fg-muted' },
} satisfies Record<DelegatedTask['status'], { label: string; color: string }>;

export function DelegatedTaskList({ tasks }: { tasks: PersonalTask['delegatedTasks'] }) {
  if (!tasks?.length) return null;
  return (
    <section aria-label="子任务" className="my-3 min-w-0 text-[13px]">
      <h3 className="mb-1 text-xs font-medium text-kb-fg-muted">子任务</h3>
      <ul className="m-0 list-none divide-y divide-kb-line border-y border-kb-line p-0">
        {tasks.map(task => {
          const status = statusLabels[task.status];
          return (
            <li key={task.id} className="min-w-0 py-2">
              <div className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{task.goal}</span>
                <span aria-live="polite" className={`shrink-0 text-xs ${status.color}`}>
                  {status.label}
                </span>
              </div>
              {task.summary?.trim() && (
                <p className="mt-1 whitespace-pre-wrap text-xs text-kb-fg-muted [overflow-wrap:anywhere]">
                  {task.summary}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
