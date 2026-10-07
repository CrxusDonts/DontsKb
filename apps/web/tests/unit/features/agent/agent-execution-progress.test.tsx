import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AgentTurnResult } from '../../../../src/features/agent/agent-turn-result';
import type { AgentEvent, AgentSnapshot } from '../../../../src/features/agent/agent-types';

afterEach(cleanup);
const run: AgentSnapshot['runs'][number] = {
  id: 'r1',
  taskId: 'task',
  conversationId: 'chat',
  clientOperationId: 'op',
  status: 'running',
  modelId: 'model',
  networkEnabled: true,
  traceId: 'trace',
  createdAt: '',
};
const event = (sequence: number, payload: Record<string, unknown>, runId = 'r1'): AgentEvent => ({
  schemaVersion: 1,
  conversationId: 'chat',
  runId,
  sequence,
  type: 'tool_status',
  payload,
});
const view = (item = run, events: AgentEvent[] = []) => (
  <AgentTurnResult
    run={item}
    events={events}
    proposals={[]}
    busy={false}
    onPreview={() => {}}
    onCancel={() => {}}
    onResume={() => {}}
  />
);
it('shows only real spans, merges snapshot overlap, and keeps concurrent and retry attempts separate', () => {
  render(
    view({ ...run, timeline: [{ type: 'tool_status', spanId: 'read', name: 'read_document', status: 'completed' }] }, [
      event(1, { spanId: 'read', name: 'read_document', status: 'started' }),
      event(2, { spanId: 'search1', name: 'search_knowledge', status: 'failed' }),
      event(3, { spanId: 'search2', name: 'search_knowledge', status: 'started' }),
      event(4, { spanId: 'old', name: 'read_tree', status: 'running' }, 'older'),
    ]),
  );
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  const progress = screen.getByRole('list', { name: '本轮执行阶段' });
  expect(progress.querySelectorAll('li')).toHaveLength(3);
  expect(progress).toHaveTextContent('读取文章 · 已完成');
  expect(progress).toHaveTextContent('搜索知识库 · 失败');
  expect(progress).toHaveTextContent('搜索知识库 · 已开始');
  expect(progress).not.toHaveTextContent('页面目录');
  expect(progress).not.toHaveTextContent('生成内容提案');
});
it('does not turn an interrupted started span into a completed stage and keeps recovery available', () => {
  render(
    view({ ...run, status: 'interrupted' }, [event(1, { spanId: 'read', name: 'read_document', status: 'started' })]),
  );
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  expect(screen.getByRole('list', { name: '本轮执行阶段' })).toHaveTextContent('读取文章 · 已开始');
  expect(screen.getByRole('list', { name: '本轮执行阶段' })).not.toHaveTextContent('已完成');
  expect(screen.getByRole('button', { name: '继续运行' })).toBeEnabled();
});
