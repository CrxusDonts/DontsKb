// These fixtures exercise deferred Agent sources with the capability explicitly enabled.
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentHistory } from '../../../../src/features/agent/agent-history';
import type { useAgentConversation } from '../../../../src/features/agent/use-agent-conversation';
import { deferred } from '../../../support/deferred';

const item = (id: string, title = id) => ({ id, title, updatedAt: '2026-10-06T00:00:00Z', archived: false });
type Page = { items: ReturnType<typeof item>[]; nextCursor: string | null };
function fixture(list: ReturnType<typeof vi.fn>) {
  const agent = { list, busy: false, setError: vi.fn(), setConversationId: vi.fn(), act: vi.fn() };
  render(<AgentHistory agent={agent as unknown as ReturnType<typeof useAgentConversation>} onSelect={vi.fn()} />);
  return agent;
}
it('requests chat history by default and starts a fresh server-filtered task list on group change', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [item('普通对话')], nextCursor: 'chat-cursor' })
    .mockResolvedValue({ items: [item('博客发布信息')], nextCursor: 'task-cursor' });
  fixture(list);
  await screen.findByRole('button', { name: /普通对话/ });
  expect(list).toHaveBeenLastCalledWith('', false, undefined, 'chat');
  fireEvent.click(screen.getByRole('button', { name: '功能任务' }));
  await screen.findByRole('button', { name: /博客发布信息/ });
  expect(list).toHaveBeenLastCalledWith('', false, undefined, 'tasks');
  expect(screen.queryByRole('button', { name: /普通对话/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('', false, 'task-cursor', 'tasks'));
});
it('shows immediate loading then a local retry instead of presenting load failure as an empty history', async () => {
  const list = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ items: [item('恢复的会话')], nextCursor: null });
  fixture(list);
  expect(screen.getByRole('status')).toHaveTextContent('正在读取会话');
  expect(await screen.findByRole('alert')).toHaveTextContent('会话历史暂时无法读取');
  expect(screen.queryByText('没有找到会话。')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试读取会话' }));
  expect(await screen.findByRole('button', { name: /恢复的会话/ })).toBeEnabled();
});
it('retries failed pagination without losing already loaded conversations or advancing the cursor', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [item('第一条')], nextCursor: 'next' })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ items: [item('第二条')], nextCursor: null });
  fixture(list);
  await screen.findByRole('button', { name: /第一条/ });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('更多会话暂时无法读取');
  expect(screen.getByRole('button', { name: /第一条/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '重试加载更多' }));
  await screen.findByRole('button', { name: /第二条/ });
  expect(list.mock.calls.slice(1).map(call => call[2])).toEqual(['next', 'next']);
});
it('discards an older pagination response when a new history search has started', async () => {
  const next = deferred<Page>();
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [item('原会话')], nextCursor: 'next' })
    .mockImplementationOnce(() => next.promise)
    .mockResolvedValue({ items: [item('新的会话')], nextCursor: null });
  fixture(list);
  await screen.findByRole('button', { name: /原会话/ });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索标题和消息' }), { target: { value: '新的' } });
  await screen.findByRole('button', { name: /新的会话/ });
  await act(async () => {
    next.resolve({ items: [item('过期分页')], nextCursor: 'old' });
    await next.promise;
  });
  expect(screen.queryByRole('button', { name: /原会话|过期分页/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
});
