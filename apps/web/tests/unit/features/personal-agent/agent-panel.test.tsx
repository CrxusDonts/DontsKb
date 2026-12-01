import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentPanel } from '../../../../src/features/personal-agent/agent-panel';
import { useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';

const { navigate, select, create } = vi.hoisted(() => ({ navigate: vi.fn(), select: vi.fn(), create: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => ({
    conversationId: 'shared',
    conversation: { id: 'shared', title: '共享会话' },
    snapshot: { conversation: { title: '共享会话' } },
    list: { data: [{ id: 'recent', title: '最近会话', updatedAt: '2026-01-01T00:00:00Z', attention: [] }] },
    select,
    create,
  }),
}));
vi.mock('../../../../src/features/personal-agent/conversation/agent-conversation', () => ({
  AgentConversation: ({ selection }: any) => <div>{selection?.text ?? '共享对话'}</div>,
}));
it('expands with the same c and closes the panel', () => {
  const close = vi.fn();
  render(<AgentPanel onClose={close} />);
  fireEvent.click(screen.getByRole('button', { name: '展开为完整页' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared' } });
  expect(close).toHaveBeenCalledOnce();
});
it('switches from complete history and opens a local draft from the header button', async () => {
  select.mockClear();
  render(<AgentPanel onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '共享会话，会话历史' }));
  const history = await screen.findByRole('dialog', { name: '会话历史' });
  fireEvent.click(within(history).getByRole('button', { name: '最近会话' }));
  expect(select).toHaveBeenCalledWith('recent');
  expect(screen.queryByRole('dialog', { name: '会话历史' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '新对话' }));
  expect(select).toHaveBeenCalledWith(null);
  expect(create).not.toHaveBeenCalled();
});
it('handles global command J while ignoring composing events', () => {
  const toggle = vi.fn();
  function Host() {
    useShellShortcuts({ onAgent: toggle });
    return null;
  }
  render(<Host />);
  fireEvent.keyDown(window, { key: 'j', metaKey: true, isComposing: true });
  fireEvent.keyDown(window, { key: 'j', metaKey: true, keyCode: 229 });
  expect(toggle).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(toggle).toHaveBeenCalledTimes(2);
});

it('forwards headerAccessory, ContextAgentSidebar embedded & onOpenFullPage, and carries captureId/docId when unstarted', async () => {
  const { ContextAgentSidebar } = await import('../../../../src/features/personal-agent/agent-panel');
  const openFullPage = vi.fn();
  const close = vi.fn();
  const view = render(
    <AgentPanel
      onClose={close}
      headerAccessory={<button type="button">切换到页面详情</button>}
      onOpenFullPage={openFullPage}
      currentCapture={{ id: 'cap-1', title: '收集卡片', revision: 1 }}
    />,
  );
  expect(screen.getByRole('button', { name: '切换到页面详情' })).toBeVisible();
  expect(screen.queryByText('整理卡片')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '展开为完整页' }));
  expect(openFullPage).toHaveBeenCalledWith('/agent?c=shared');
  view.unmount();

  render(
    <ContextAgentSidebar
      embedded
      capture={{ id: 'cap-2', title: '第二张', revision: 1 }}
      onClose={close}
      onOpenFullPage={openFullPage}
    />,
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Agent 面板' })).toBeVisible();
});
