import { createRoot } from 'react-dom/client';
import type { AgentSnapshot } from '../../../src/features/agent/agent-types';
import { AgentTaskProgress } from '../../../src/features/agent/agent-task-progress';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/agent/agent-panel.css';

const task: AgentSnapshot['tasks'][number] = {
  id: '00000000-0000-7000-8000-000000000001',
  goal: '综合三篇文章，形成带证据的迁移建议',
  goalRevision: 2,
  delivery: 'answer',
  structured: true,
  criteria: ['覆盖三篇文章', '标明冲突与不确定性'],
  progress: [
    { id: 'read', label: '阅读三篇文章', status: 'completed' },
    { id: 'compare', label: '比较结论与冲突', status: 'in_progress', detail: '已整理两处差异' },
    { id: 'write', label: '形成迁移建议', status: 'pending' },
  ],
  status: 'active',
  modelRequests: 4,
  toolCalls: 9,
  repairCount: 0,
  updatedAt: new Date().toISOString(),
};
const artifacts: AgentSnapshot['artifacts'] = [
  {
    id: '00000000-0000-7000-8000-000000000002',
    taskId: task.id,
    revision: 1,
    kind: 'evidence',
    title: '文章 A 证据',
    size: 320,
    createdAt: new Date().toISOString(),
  },
];

createRoot(document.getElementById('root')!).render(
  <main className="mx-auto flex min-h-screen max-w-md items-start bg-canvas pt-6">
    <section className="w-full" aria-label="助手任务协议预览">
      <AgentTaskProgress task={task} artifacts={artifacts} busy={false} />
    </section>
  </main>,
);
