import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AgentCenter from '../../../../src/features/personal-agent/agent-page';

const navigate = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  owner: 'owner',
  origin: 'http://localhost',
  approvalScope: 'owner-origin',
  conversationId: null,
  snapshot: null,
  busy: false,
  connected: false,
  error: null,
  list: {
    data: [] as {
      sequence: number;
      createdAt: string;
      id: string;
      title: string;
      updatedAt: string;
      activeTasks: number;
      pendingApprovals: number;
      completedTasks: number;
    }[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  models: { data: [{ available: false }], isPending: false, refetch: vi.fn() },
  create: vi.fn(),
  select: vi.fn(),
  proposalApi: {},
  retry: vi.fn(),
}));
vi.mock('../../../../src/features/personal-agent/use-personal-agent', () => ({ usePersonalAgent: () => state }));
vi.mock('../../../../src/app/capabilities', () => ({ personalAgentEnabled: () => true, legacyAgentEnabled: false }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigate,
  useRouter: () => ({ navigate }),
}));
beforeEach(() => {
  state.list.data = [];
  state.list.isPending = false;
  state.list.isError = false;
});
it('uses the shared workspace navigation and opens system settings directly', async () => {
  render(<AgentCenter />);
  const navigation = screen.getByRole('navigation', { name: '主导航' });
  expect(navigation).toBeVisible();
  expect(screen.queryByRole('link', { name: '设置' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '账户与设置' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '设置' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/settings', search: { returnTo: '/' } });
  expect(screen.queryByRole('dialog', { name: 'Agent 设置' })).not.toBeInTheDocument();
});
it('shows a true first-use state without irrelevant search and implementation-limit copy', () => {
  render(<AgentCenter />);
  expect(screen.getByText('还没有会话')).toBeVisible();
  expect(screen.queryByRole('searchbox', { name: '搜索会话' })).not.toBeInTheDocument();
  expect(screen.queryByText('最近会话中没有匹配项')).not.toBeInTheDocument();
  expect(screen.queryByText('显示最近 50 个会话')).not.toBeInTheDocument();
});
it('provides a clear-search action only for a real search with no results', () => {
  state.list.data = [
    {
      sequence: 0,
      createdAt: '2026-11-08T00:00:00Z',
      id: 'conversation',
      title: '已有会话',
      updatedAt: '2026-11-08T00:00:00Z',
      activeTasks: 1,
      pendingApprovals: 0,
      completedTasks: 0,
    },
  ];
  render(<AgentCenter />);
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索会话' }), { target: { value: '不存在' } });
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
  expect(screen.getByRole('button', { name: '已有会话' })).toBeVisible();
});
it('lets a user clear an empty status filter without creating another conversation', () => {
  state.list.data = [
    {
      sequence: 0,
      createdAt: '2026-11-08T00:00:00Z',
      id: 'conversation',
      title: '已有会话',
      updatedAt: '2026-11-08T00:00:00Z',
      activeTasks: 1,
      pendingApprovals: 0,
      completedTasks: 0,
    },
  ];
  render(<AgentCenter />);
  fireEvent.click(screen.getByRole('button', { name: '已完成' }));
  fireEvent.click(screen.getByRole('button', { name: '查看全部会话' }));
  expect(screen.getByRole('button', { name: '已有会话' })).toBeVisible();
});
it('keeps read failures distinct from an empty account and offers retry', () => {
  state.list.isError = true;
  render(<AgentCenter />);
  expect(screen.getByText('会话暂时无法读取')).toBeVisible();
  expect(screen.queryByText('还没有会话')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试读取会话' }));
  expect(state.list.refetch).toHaveBeenCalled();
});

function render(ui: Parameters<typeof rtlRender>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}
