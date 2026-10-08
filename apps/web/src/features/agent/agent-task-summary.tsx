import { AgentTaskList } from '@dontskb/ui/agent-task';
import { useState } from 'react';
import type { AgentSnapshot } from './agent-types';
import type { ConversationPurpose } from './agent-business-result';
import { AgentTaskMaterials, type ReadTaskArtifact } from './agent-task-materials';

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
export function AgentTaskPlan({
  task,
  artifacts,
  purpose,
  loadArtifact,
}: {
  task: Task;
  artifacts: Artifact[];
  purpose?: ConversationPurpose | undefined;
  loadArtifact?: ReadTaskArtifact | undefined;
}) {
  const [open, setOpen] = useState(false);
  const check = task.check as { status?: string; feedback?: string } | undefined;
  if (!task.structured && !task.progress.length && task.status !== 'blocked' && !artifacts.length) return null;
  return (
    <section className="agent-task-progress mb-5 w-full min-w-0 text-xs">
      {task.structured || task.progress.length || task.status === 'blocked' ? (
        <AgentTaskList
          title={`任务计划 · ${labels[task.status]}`}
          items={task.progress.map(step => ({
            id: step.id,
            title: step.label,
            status: step.status === 'in_progress' ? 'in-progress' : step.status,
            detail: step.detail,
          }))}
          collapseOnComplete={false}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
      {artifacts.length ? (
        loadArtifact ? (
          <AgentTaskMaterials artifacts={artifacts} purpose={purpose} loadArtifact={loadArtifact} />
        ) : (
          <p className="text-muted">已保存 {artifacts.length} 份任务材料</p>
        )
      ) : null}
      {check?.status === 'incomplete' && check.feedback ? <p className="text-danger">{check.feedback}</p> : null}
    </section>
  );
}
