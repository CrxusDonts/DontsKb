import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TaskMessage } from '../../../src/features/personal-agent/messages/task-message';
import type { PersonalTask } from '../../../src/features/personal-agent/runtime/task-stream';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

const task = {
  id: 't',
  goal: '整理资料',
  goalRevision: 1,
  status: 'blocked',
  blocker: 'partial_delivery',
  answer: '现有资料不足以确认结论。',
  deliveries: [
    {
      deliveryId: 'd-1',
      kind: 'answer',
      label: '整理结论',
      required: true,
      status: 'incomplete',
      ref: null,
      reason: '现有资料不足以确认结论',
      nextAction: '补充更多访谈材料后继续',
      receiptOperationId: null,
    },
  ],
  materials: [],
  proposals: [],
  toolCalls: 0,
  activeMillis: 0,
  activityEvents: [],
} as unknown as PersonalTask;
function Fixture() {
  const [mode, setMode] = useState<'loading' | 'error' | 'ready'>('loading');
  return (
    <main className="min-h-dvh bg-kb-surface p-6 text-kb-fg">
      <button onClick={() => setMode('error')}>模拟读取失败</button>
      <button onClick={() => setMode('ready')}>重试读取</button>
      {mode === 'loading' && <p role="status">正在读取对话…</p>}
      {mode === 'error' && <p role="alert">对话暂时无法读取</p>}
      {mode === 'ready' && (
        <TaskMessage
          task={task}
          busy={false}
          pending={null}
          save={async () => 'acknowledged'}
          read={async () => {
            throw Error();
          }}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
