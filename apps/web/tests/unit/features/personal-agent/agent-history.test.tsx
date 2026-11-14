import type { BackendComponents } from '@dontskb/api-client';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { AgentHistory } from '../../../../src/features/personal-agent/conversation/agent-history';

type Attention = BackendComponents['schemas']['AgentConversationAttention'];
const approval = (id: string): Attention => ({
  kind: 'approval',
  taskId: 'task',
  proposalId: id,
  title: `修改 ${id}`,
  status: 'pending',
});
const conversation = (id: string, attention: Attention[] = []) => ({
  id,
  title: `对话${id}`,
  sequence: 0,
  attention,
  createdAt: '2026-11-14T00:00:00Z',
  updatedAt: '2026-11-14T00:00:00Z',
});
it('groups by local day, sorts latest activity, and leaves ordinary conversations quiet', () => {
  const now = new Date(2026, 10, 14, 12);
  const conversations = [0, 1, 4, 12]
    .map((days, i) => ({ ...conversation(String(i)), updatedAt: new Date(2026, 10, 14 - days, 8).toISOString() }))
    .reverse();
  const select = vi.fn(),
    create = vi.fn();
  render(
    <AgentHistory
      conversations={conversations}
      selectedId="0"
      onSelect={select}
      onCreate={create}
      onLocate={vi.fn()}
      now={now}
    />,
  );
  for (const group of ['今天', '昨天', '过去 7 天', '更早']) expect(screen.getByText(group)).toBeVisible();
  expect(screen.getByRole('button', { name: '对话0' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('group', { name: '筛选会话' })).not.toBeInTheDocument();
  expect(screen.queryByText(/待你确认|处理中|已完成/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '对话1' }));
  expect(select).toHaveBeenCalledWith('1');
  fireEvent.click(screen.getByRole('button', { name: '新对话' }));
  expect(create).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '不存在' } });
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
  expect(screen.getByRole('button', { name: '对话1' })).toBeVisible();
});
it('locates a specific task separately from opening its conversation', () => {
  const locate = vi.fn(),
    select = vi.fn();
  const target: Attention = { kind: 'task', taskId: 't', proposalId: null, title: '查证资料', status: 'running' };
  render(
    <AgentHistory
      conversations={[conversation('c', [target])]}
      selectedId={null}
      onCreate={vi.fn()}
      onSelect={select}
      onLocate={locate}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '有任务正在处理' }));
  expect(locate).toHaveBeenCalledWith('c', target);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '对话c' }));
  expect(select).toHaveBeenCalledWith('c');
});
it('lets the user choose the exact approval when several need attention', async () => {
  const locate = vi.fn(),
    targets = [approval('first'), approval('second')];
  const props = {
    conversations: [conversation('c', targets)],
    selectedId: null,
    onCreate: vi.fn(),
    onSelect: vi.fn(),
    onLocate: locate,
  };
  const view = render(<AgentHistory {...props} />);
  await userEvent.click(screen.getByRole('button', { name: '2 项待你确认' }));
  await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /修改 second.*待你确认/ }));
  expect(locate).toHaveBeenCalledWith('c', targets[1]);
  view.rerender(<AgentHistory {...props} conversations={[conversation('c', [targets[0]!])]} />);
  fireEvent.click(screen.getByRole('button', { name: '1 项待你确认' }));
  expect(locate).toHaveBeenLastCalledWith('c', targets[0]);
  view.rerender(<AgentHistory {...props} conversations={[conversation('c')]} />);
  expect(screen.queryByRole('button', { name: /待你确认/ })).not.toBeInTheDocument();
});
