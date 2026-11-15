import { createRoot } from 'react-dom/client';
import { TaskRow } from '../../../src/features/personal-agent/messages/task-row';
import type { PersonalTask } from '../../../src/features/personal-agent/runtime/task-stream';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const task = {
  id: 'attention',
  goal: '介绍 MySQL 架构',
  goalRevision: 1,
  status: 'completed',
  kind: 'agent',
  answer: 'MySQL 包含连接、查询处理和存储引擎。',

  materials: [],
  codeArtifacts: [],
  proposals: [],
  modelRequests: 1,
  toolCalls: 0,
  activeMillis: 2000,
  historyTurns: 0,
  historyOmitted: 0,
} as unknown as PersonalTask;
createRoot(document.getElementById('root')!).render(
  <main className="min-h-dvh bg-kb-surface p-6 text-kb-fg">
    <TaskRow
      task={task}
      busy={false}
      cancel={async () => {}}
      action={async () => 'acknowledged'}
      material={async () => {
        throw Error('No materials in this fixture');
      }}
      pendingEdit={() => null}
      proposalApi={{} as never}
      approvalScope="fixture"
      refreshAfterWrite={() => {}}
    />
  </main>,
);
