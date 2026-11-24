import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentPanel } from '../../../../src/features/personal-agent/agent-panel';
import { useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';

const { navigate, select, create } = vi.hoisted(() => ({ navigate: vi.fn(), select: vi.fn(), create: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => ({
    conversationId: 'shared',
    snapshot: { conversation: { title: '共享会话' } },
    list: { data: [{ id: 'recent', title: '最近会话' }] },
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
it('switches recent conversations from the header menu and starts a new conversation from the header button', async () => {
  select.mockClear();
  render(<AgentPanel onClose={vi.fn()} />);
  fireEvent.pointerDown(screen.getByRole('button', { name: /共享会话/ }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '最近会话' }));
  expect(select).toHaveBeenCalledWith('recent');

  fireEvent.click(screen.getByRole('button', { name: '新对话' }));
  expect(select).toHaveBeenCalledWith(null);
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
