import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AgentPage from '../../../../src/features/personal-agent/agent-page';
import { OutputActionBar } from '../../../../src/features/personal-agent/workspace/output-action-bar';
const { navigate, hook, state, conversationProps } = vi.hoisted(() => ({
  navigate: vi.fn(),
  hook: vi.fn(),
  conversationProps: { current: null as Record<string, any> | null },
  state: {
    conversationId: 'url-id',
    snapshot: {
      conversation: { id: 'url-id', title: '当前会话' },
      tasks: [
        { id: 'task-1', modelRequests: 2, toolCalls: 3, activeMillis: 61000 },
        { id: 'task-2', modelRequests: 1, toolCalls: 2, activeMillis: 2000 },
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
  AgentConversation: (props: Record<string, any>) => {
    conversationProps.current = props;
    return <div>共享对话</div>;
  },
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

it('opens the workspace pane on the files tab when onOpenWorkspaceFile is triggered for a script path', async () => {
  render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('region', { name: '任务工作台' })).not.toBeInTheDocument();
  await act(async () => {
    conversationProps.current?.onOpenWorkspaceFile?.('task-1', 'draw_arch.py');
  });
  expect(screen.getByRole('region', { name: '任务工作台' })).toBeVisible();
  expect(screen.getByRole('tab', { name: '文件与终端' })).toHaveAttribute('aria-selected', 'true');
});

it('resets OutputActionBar status when switching output and clears status after 2.5s', async () => {
  vi.useFakeTimers();
  try {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const baseOutput = {
      id: 'out-1',
      taskId: 't1',
      relativePath: 'outputs/a.md',
      workspacePath: '/home/user/workspace/outputs/a.md',
      fileName: 'a.md',
      role: 'output' as const,
      contentType: 'text/markdown',
      size: 100,
      sha256: 'a'.repeat(64),
      assetId: 'asset-1',
      sourceKind: 'explicit' as const,
    };
    const view = render(<OutputActionBar output={baseOutput} loaded={{ bytes: new Uint8Array(), text: 'hello' }} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: '更多产物操作' }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: '复制文本内容' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制内容');

    // Switching output immediately clears status
    view.rerender(
      <OutputActionBar
        output={{ ...baseOutput, id: 'out-2', fileName: 'b.md' }}
        loaded={{ bytes: new Uint8Array(), text: 'world' }}
      />,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Auto-clears after 2.5s
    fireEvent.pointerDown(screen.getByRole('button', { name: '更多产物操作' }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: '复制文本内容' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制内容');
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
