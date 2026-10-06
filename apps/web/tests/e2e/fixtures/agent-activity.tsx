import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgentTurnResult } from '../../../src/features/agent/agent-turn-result';
import type { AgentEvent, AgentSnapshot } from '../../../src/features/agent/agent-types';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/features/agent/agent-panel.css';

const event = (sequence: number, payload: Record<string, unknown>, runId = 'run'): AgentEvent => ({
  schemaVersion: 1,
  conversationId: 'chat',
  runId,
  sequence,
  type: 'tool_status',
  payload,
});
const events = [
  event(1, { spanId: 'read', name: 'read_document', status: 'started' }),
  event(2, {
    spanId: 'search',
    name: 'search_knowledge',
    status: 'failed',
    errorCode: 'tool_failed',
    inputSummary: { documentId: 'private-document-id', baseRevision: 42, query: '保存机制' },
  }),
  event(3, { spanId: 'retry', name: 'search_knowledge', status: 'completed' }),
  event(4, { spanId: 'old', name: 'read_tree', status: 'running' }, 'old-run'),
];
const run: AgentSnapshot['runs'][number] = {
  id: 'run',
  taskId: 'task',
  conversationId: 'chat',
  clientOperationId: 'op',
  status: 'interrupted',
  modelId: 'fixture',
  networkEnabled: true,
  traceId: 'trace',
  createdAt: '',
  timeline: [{ type: 'tool_status', spanId: 'read', name: 'read_document', status: 'completed' }],
};
function View() {
  const [text, setText] = useState('尚未发送的补充要求');
  const [resumed, setResumed] = useState(false);
  return (
    <main className="mx-auto max-w-md p-4">
      <AgentTurnResult
        run={run}
        events={events}
        proposals={[]}
        busy={false}
        onPreview={() => {}}
        onCancel={() => {}}
        onResume={() => setResumed(true)}
      />
      <label>
        补充要求
        <textarea value={text} onChange={e => setText(e.target.value)} />
      </label>
      <output>{resumed ? '已请求继续运行' : ''}</output>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<View />);
