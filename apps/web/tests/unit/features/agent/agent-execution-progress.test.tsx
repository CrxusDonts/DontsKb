import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  expect(progress.querySelectorAll('li')[0]).toHaveTextContent(/读取文章.*已完成/);
  expect(progress.querySelectorAll('li')[1]).toHaveTextContent(/搜索知识库.*失败/);
  expect(progress.querySelectorAll('li')[2]).toHaveTextContent(/搜索知识库.*运行中/);
  expect(progress).not.toHaveTextContent('页面目录');
  expect(progress).not.toHaveTextContent('生成内容提案');
});
it('does not turn an interrupted started span into a completed stage and keeps recovery available', () => {
  render(
    view({ ...run, status: 'interrupted' }, [event(1, { spanId: 'read', name: 'read_document', status: 'started' })]),
  );
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  expect(screen.getByRole('list', { name: '本轮执行阶段' })).toHaveTextContent('读取文章未完成');
  expect(screen.getByRole('list', { name: '本轮执行阶段' })).not.toHaveTextContent('已完成');
  expect(screen.getByRole('button', { name: '继续运行' })).toBeEnabled();
});

it('preserves the reader disclosure choice when a run finishes', () => {
  const events = [event(1, { spanId: 'read', name: 'read_document', status: 'running' })];
  const rendered = render(view(run, events));
  const trigger = screen.getByRole('button', { name: /查看过程/ });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  rendered.rerender(view({ ...run, status: 'completed' }, events));
  expect(screen.getByRole('button', { name: /查看过程/ })).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  rendered.rerender(view({ ...run, status: 'waiting_confirmation' }, events));
  expect(screen.getByRole('button', { name: /查看过程/ })).toHaveAttribute('aria-expanded', 'true');
});

it('shows useful tool targets and results and keeps model diagnostics out of the operation list', () => {
  render(
    view({
      ...run,
      status: 'completed',
      timeline: [
        { type: 'model_status', spanId: 'model', status: 'completed', modelCallIndex: 1 },
        {
          type: 'tool_status',
          spanId: 'search',
          name: 'search_knowledge',
          status: 'completed',
          inputSummary: { query: '保存机制' },
          resultSummary: { itemCount: 3 },
        },
      ],
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  const progress = screen.getByRole('list', { name: '本轮执行阶段' });
  expect(progress.querySelectorAll('li')).toHaveLength(1);
  expect(progress).toHaveTextContent('保存机制');
  expect(progress).toHaveTextContent('找到 3 项结果');
  expect(progress).not.toHaveTextContent('此项操作已完成');
});

it('replays real tool commentary once and before its tool group from a persisted snapshot', () => {
  render(
    view({
      ...run,
      status: 'completed',
      timeline: [
        {
          type: 'model_status',
          spanId: 'model',
          status: 'completed',
          modelCallIndex: 1,
          commentary: '先核对这篇文章。',
        },
        {
          type: 'tool_status',
          spanId: 'read',
          name: 'read_document',
          status: 'completed',
          turnIndex: 1,
          resultSummary: { title: '设计笔记' },
        },
        { type: 'model_status', spanId: 'answer', status: 'completed', modelCallIndex: 2 },
      ],
    }),
  );
  const commentary = screen.getByText('先核对这篇文章。');
  const group = screen.getByRole('button', { name: /查看过程/ });
  expect(commentary.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getAllByText('先核对这篇文章。')).toHaveLength(1);
});

it('reveals readable result excerpts without requiring technical payloads', async () => {
  render(
    view({
      ...run,
      status: 'completed',
      timeline: [
        {
          type: 'tool_status',
          spanId: 'read',
          name: 'read_document',
          status: 'completed',
          resultSummary: {
            title: '保存机制',
            excerpt: '停止输入后自动保存，冲突时保留草稿。',
            documentId: 'private-id',
          },
        },
      ],
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: /查看过程/ }));
  fireEvent.click(screen.getByRole('button', { name: /读取文章/ }));
  expect(screen.getByRole('region', { name: '读取文章结果' })).toHaveTextContent(
    '停止输入后自动保存，冲突时保留草稿。',
  );
  await waitFor(() => expect(screen.getByRole('region', { name: '读取文章结果' })).toBeVisible());
  expect(screen.getByText('private-id')).not.toBeVisible();
});
