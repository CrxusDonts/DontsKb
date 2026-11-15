import { createRoot } from 'react-dom/client';
import { TaskProgress } from '../../../src/features/personal-agent/messages/task-progress';
import type { PersonalTask } from '../../../src/features/personal-agent/runtime/task-stream';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const item = {
  id: 'one',
  taskId: 'fixture',
  callId: 'call',
  kind: 'tool' as const,
  name: 'read_document',
  status: 'completed' as const,
  preview: '已读取合成材料',
  outputPreview: '',
  startedAt: '2026-11-14T00:00:00Z',
  durationMillis: 1,
  revision: 1,
};
let failed = false;
let detailCalls = 0;
const api = {
  executionItems: async (_id: string, cursor?: string) => {
    await new Promise(resolve => setTimeout(resolve, 400));
    if (cursor && !failed) {
      failed = true;
      throw Error('synthetic');
    }
    return cursor
      ? { items: [{ ...item, id: 'older', preview: '更早的合成步骤' }] }
      : { items: [item], nextCursor: 'before' };
  },
  executionItem: async () => {
    detailCalls++;
    const detail = {
      item,
      input: detailCalls === 1 ? '迟到详情' : '重新读取的详情',
      output: '',
      inputTruncated: false,
      outputTruncated: false,
    };
    if (detailCalls === 1)
      return new Promise<typeof detail>(resolve => {
        Reflect.set(window, 'resolveFixtureDetail', () => resolve(detail));
      });
    return detail;
  },
};
const task = {
  id: 'fixture',
  status: 'completed',
  materials: [],
  toolCalls: 1,
  activeMillis: 1000,
  plan: '',
  activityEvents: [],
} as unknown as PersonalTask;
createRoot(document.getElementById('root')!).render(
  <main className="min-h-dvh bg-kb-surface p-8 text-kb-fg">
    <TaskProgress task={task} hasText api={api} />
  </main>,
);
