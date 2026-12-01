import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import AgentPage from '../../../../src/features/personal-agent/agent-page';

const loading = vi.hoisted(() => {
  let finish!: () => void;
  const promise = new Promise<void>(resolve => {
    finish = resolve;
  });
  return { promise, finish, ready: false };
});
vi.mock('../../../../src/features/personal-agent/conversation/agent-conversation', () => ({
  AgentConversation: () => {
    if (!loading.ready) throw loading.promise;
    return (
      <div role="log" aria-label="Agent 对话">
        已经载入的对话
      </div>
    );
  },
}));
vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => ({
    owner: 'owner',
    origin: 'http://localhost',
    approvalScope: 'owner-origin',
    conversationId: 'selected',
    conversation: { id: 'selected', title: '架构图任务' },
    snapshot: { conversation: { id: 'selected', title: '架构图任务' }, tasks: [] },
    busy: false,
    connected: false,
    error: null,
    list: { data: [], isPending: false, isError: false, refetch: vi.fn() },
    models: { data: [], isPending: false, refetch: vi.fn() },
    create: vi.fn(),
    select: vi.fn(),
    proposalApi: {},
    retry: vi.fn(),
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

it('keeps the same workspace navigation while conversation code is loading and after it resolves', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Suspense fallback={<p>正在加载 Agent…</p>}>
        <AgentPage c="selected" />
      </Suspense>
    </QueryClientProvider>,
  );
  const navigation = screen.getByRole('navigation', { name: '主导航' });
  expect(navigation).toBeVisible();
  expect(screen.getByRole('heading', { name: '架构图任务' })).toBeVisible();
  expect(screen.getByRole('status', { name: '正在载入对话' })).toBeVisible();
  expect(screen.queryByText('正在加载 Agent…')).not.toBeInTheDocument();
  await act(async () => {
    loading.ready = true;
    loading.finish();
  });
  expect(await screen.findByRole('log', { name: 'Agent 对话' })).toHaveTextContent('已经载入的对话');
  expect(screen.getByRole('navigation', { name: '主导航' })).toBe(navigation);
  expect(screen.queryByRole('status', { name: '正在载入对话' })).not.toBeInTheDocument();
});
