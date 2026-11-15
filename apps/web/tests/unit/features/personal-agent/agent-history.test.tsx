import type { BackendComponents } from '@dontskb/api-client';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentHistory } from '../../../../src/features/personal-agent/conversation/agent-history';

beforeEach(() => localStorage.clear());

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
  fireEvent.click(screen.getByRole('button', { name: '昨天' }));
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
      selectedId="c"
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
    selectedId: 'c',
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

it('folds older groups, keeps manual choices across updates and restores them after search and remount', () => {
  const props = {
    conversations: [conversation('old')],
    selectedId: null,
    scope: 'owner-a',
    now: new Date(2026, 10, 15, 12),
    onSelect: vi.fn(),
    onLocate: vi.fn(),
    onCreate: vi.fn(),
  };
  const view = render(<AgentHistory {...props} />);
  const group = () => screen.getByRole('button', { name: '昨天' });
  expect(group()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: '对话old' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'old' } });
  expect(screen.getByRole('button', { name: '对话old' })).toBeVisible();
  fireEvent.click(group());
  expect(group()).toHaveAttribute('aria-expanded', 'false');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  expect(group()).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(group());
  view.rerender(<AgentHistory {...props} conversations={[{ ...conversation('old'), sequence: 2 }]} />);
  expect(group()).toHaveAttribute('aria-expanded', 'true');
  view.unmount();
  const restored = render(<AgentHistory {...props} />);
  expect(group()).toHaveAttribute('aria-expanded', 'true');
  restored.rerender(<AgentHistory {...props} scope="owner-b" />);
  expect(group()).toHaveAttribute('aria-expanded', 'false');
});

it('opens a newly selected conversation group without undoing a manual collapse on list refresh', () => {
  const props = {
    conversations: [conversation('old')],
    selectedId: null as string | null,
    now: new Date(2026, 10, 15, 12),
    onSelect: vi.fn(),
    onLocate: vi.fn(),
    onCreate: vi.fn(),
  };
  const view = render(<AgentHistory {...props} />);
  view.rerender(<AgentHistory {...props} selectedId="old" />);
  expect(screen.getByRole('button', { name: '对话old' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '昨天' }));
  view.rerender(<AgentHistory {...props} selectedId="old" conversations={[{ ...conversation('old'), sequence: 3 }]} />);
  expect(screen.getByRole('button', { name: '昨天' })).toHaveAttribute('aria-expanded', 'false');
});
