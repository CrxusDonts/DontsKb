import { Subagent, type SubagentProps } from '../cuelark/subagent';
import type { PersonalTask } from '../runtime/task-stream';

type DelegatedTask = NonNullable<PersonalTask['delegatedTasks']>[number];

const states = {
  running: { label: '运行中', status: 'running' },
  succeeded: { label: '已完成', status: 'done' },
  failed: { label: '失败', status: 'error' },
  cancelled: { label: '已取消', status: 'cancelled' },
} satisfies Record<DelegatedTask['status'], { label: string; status: SubagentProps['status'] & string }>;

export function DelegatedTaskList({ tasks }: { tasks: PersonalTask['delegatedTasks'] }) {
  if (!tasks?.length) return null;
  return (
    <section aria-label="子任务" className="my-3 grid gap-2">
      <h3 className="cue-label">子任务</h3>
      <ul className="m-0 grid list-none gap-2 p-0">
        {tasks.map(task => (
          <li key={task.id}>
            <Subagent name={states[task.status].label} status={states[task.status].status} task={task.goal}>
              {task.summary?.trim() && <p className="m-0 whitespace-pre-wrap break-words">{task.summary}</p>}
            </Subagent>
          </li>
        ))}
      </ul>
    </section>
  );
}
