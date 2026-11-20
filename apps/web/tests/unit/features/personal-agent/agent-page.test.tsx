import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AgentPage from '../../../../src/features/personal-agent/agent-page';
const { navigate, hook, state } = vi.hoisted(() => ({
  navigate: vi.fn(),
  hook: vi.fn(),
  state: {
    conversationId: 'url-id',
    snapshot: {
      conversation: { id: 'url-id', title: '当前会话' },
      tasks: [
        { modelRequests: 2, toolCalls: 3, activeMillis: 61000 },
        { modelRequests: 1, toolCalls: 2, activeMillis: 2000 },
      ],
    },
    list: { data: [], isPending: false },
    models: { data: [] },
    busy: false,
    select: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: (...args: unknown[]) => {
    hook(...args);
    return state;
  },
}));
vi.mock('../../../../src/features/personal-agent/conversation/agent-conversation', () => ({
  AgentConversation: () => <div>共享对话</div>,
}));
vi.mock('../../../../src/features/workspace/workspace-shell', () => ({
  WorkspaceShell: ({ editor, sidebarContext, pageTopBar }: any) => (
    <>
      {sidebarContext}
      {pageTopBar}
      {editor}
    </>
  ),
}));
beforeEach(() => vi.clearAllMocks());
it('uses c as the selected conversation and navigates history through the URL', () => {
  render(<AgentPage c="url-id" />);
  expect(hook).toHaveBeenCalledWith('url-id', expect.any(Function));
  const select = hook.mock.calls[0]![1];
  select('other');
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'other' } });
  expect(screen.getByRole('heading', { name: '当前会话' })).toBeVisible();
});
it('redirects a legacy saved selection only when c is absent', () => {
  render(<AgentPage />);
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'url-id' }, replace: true });
});
it('sums real task usage in the information popover', () => {
  render(<AgentPage c="url-id" />);
  fireEvent.click(screen.getByRole('button', { name: '会话用量' }));
  expect(screen.getByText('模型请求 3 次')).toBeVisible();
  expect(screen.getByText('工具调用 5 次')).toBeVisible();
  expect(screen.getByText('用时 01:03')).toBeVisible();
});
it('starts with workspace pane collapsed for plain tasks and toggles it from the top bar', () => {
  render(<AgentPage c="url-id" />);
  const toggle = screen.getByRole('button', { name: '打开任务工作台' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: '任务工作台' })).not.toBeInTheDocument();

  fireEvent.click(toggle);
  expect(screen.getByRole('region', { name: '任务工作台' })).toBeVisible();
  expect(screen.getByRole('button', { name: '收起任务工作台' })).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(screen.getByRole('button', { name: '收起工作台' }));
  expect(screen.queryByRole('region', { name: '任务工作台' })).not.toBeInTheDocument();
});
