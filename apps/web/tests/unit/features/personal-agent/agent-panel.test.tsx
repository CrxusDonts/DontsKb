import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { AgentPanel } from '../../../../src/features/personal-agent/agent-panel';
import { useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';

const {
  navigate,
  select,
  create,
  delegatedTaskDetail,
  cancelDelegatedTask,
  compactConversation,
  snapshotRef,
  listRef,
} = vi.hoisted(() => ({
  navigate: vi.fn(),
  select: vi.fn(),
  create: vi.fn(),
  delegatedTaskDetail: vi.fn(),
  cancelDelegatedTask: vi.fn(),
  compactConversation: vi.fn(),
  snapshotRef: {
    current: {
      conversation: { title: '共享会话' } as { id?: string; title: string },
      messages: [] as Record<string, any>[],
      tasks: [] as Record<string, any>[],
    },
  },
  listRef: {
    current: [{ id: 'recent', title: '最近会话', updatedAt: '2026-01-01T00:00:00Z', attention: [] as any[] }],
  },
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({
  usePersonalAgent: () => ({
    origin: 'http://localhost',
    owner: 'owner-1',
    conversationId: 'shared',
    conversation: { id: 'shared', title: '共享会话' },
    snapshot: snapshotRef.current,
    list: { data: listRef.current },
    select,
    create,
    delegatedTaskDetail,
    cancelDelegatedTask,
    compactConversation,
    compacting: false,
  }),
}));
vi.mock('../../../../src/features/personal-agent/conversation/agent-conversation', () => ({
  AgentConversation: ({
    selection,
    onOpenDelegatedTask,
    onOpenWorkspaceOutput,
    onOpenWorkspaceFiles,
    onOpenWorkspaceFile,
    externalStarter,
  }: any) => (
    <div>
      <span>{selection?.text ?? '共享对话'}</span>
      {externalStarter?.text && <span data-testid="panel-starter">{externalStarter.text}</span>}
      <button type="button" onClick={() => onOpenDelegatedTask?.('task-sub', 'child-1')}>
        打开子任务卡片
      </button>
      <button
        type="button"
        onClick={() => onOpenWorkspaceOutput?.({ kind: 'output', taskId: 'task-art', outputId: 'out-1' })}
      >
        打开产物卡片
      </button>
      <button type="button" onClick={() => onOpenWorkspaceFiles?.('task-files')}>
        打开工作区文件
      </button>
      <button type="button" onClick={() => onOpenWorkspaceFile?.('task-file', 'report.md')}>
        打开单个文件
      </button>
    </div>
  ),
}));
it('expands with the same c and closes the panel', () => {
  const close = vi.fn();
  render(<AgentPanel onClose={close} />);
  fireEvent.click(screen.getByRole('button', { name: '展开为完整页' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared' } });
  expect(close).toHaveBeenCalledOnce();
});
it('switches from complete history via the title menu and opens a local draft from the header button', async () => {
  const user = userEvent.setup();
  select.mockClear();
  render(<AgentPanel onClose={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: '共享会话，会话菜单' }));
  await user.click(await screen.findByRole('menuitem', { name: '会话历史' }));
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

it('switches seamlessly into secondary subagent inspector view inside ⌘J panel and returns with prefilled follow-up', async () => {
  snapshotRef.current = {
    conversation: { title: '共享会话' },
    messages: [],
    tasks: [
      {
        id: 'task-sub',
        delegatedTasks: [
          {
            id: 'child-1',
            role: '内容审阅',
            goal: '严格审阅第 01 篇博客',
            status: 'succeeded',
            summary: '提出 3 条建议',
            durationMs: 26000,
            iterationCount: 1,
            fullResultChars: 1680,
          },
          {
            id: 'child-2',
            role: '知识调研',
            goal: '抽读参考文档',
            status: 'running',
            currentActivity: 'read_document · 第 1 页',
          },
        ],
      },
    ],
  };
  delegatedTaskDetail.mockResolvedValue({
    task: snapshotRef.current.tasks[0]!.delegatedTasks[0],
    fullOutput: '## 审阅结论\n\n第一条建议详情。',
    steps: [],
    materials: [],
  });

  render(<AgentPanel onClose={vi.fn()} />);
  // Zero detail fetch before user clicks a subagent card
  expect(delegatedTaskDetail).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '打开子任务卡片' }));
  expect(await screen.findByRole('heading', { name: '审阅结论' })).toBeVisible();
  expect(screen.getByRole('button', { name: '返回对话' })).toBeVisible();
  expect(screen.getByRole('button', { name: '切换同批子任务' })).toHaveTextContent('1 / 2');
  expect(screen.getByRole('button', { name: '在完整页打开' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '基于此结果追问' }));
  expect(screen.queryByRole('button', { name: '返回对话' })).not.toBeInTheDocument();
  expect(screen.getByTestId('panel-starter')).toHaveTextContent(/内容审阅/);
});

it('keeps mini panel top bar slim without ContextMeter (delegated to composer) and folds rename into title menu', async () => {
  const user = userEvent.setup();
  snapshotRef.current = {
    conversation: { title: '共享会话' },
    messages: [],
    tasks: [],
  };
  render(<AgentPanel onClose={vi.fn()} />);
  expect(screen.queryByRole('button', { name: /上下文占用/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重命名对话' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '共享会话，会话菜单' }));
  expect(await screen.findByRole('menuitem', { name: '重命名对话' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '会话历史' })).toBeVisible();
});

it('wires workspace output and file clicks in AgentPanel to full-page navigation with task context', () => {
  navigate.mockClear();
  const close = vi.fn();
  render(<AgentPanel onClose={close} />);

  fireEvent.click(screen.getByRole('button', { name: '打开产物卡片' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared', task: 'task-art' } });
  expect(close).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: '打开工作区文件' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared', task: 'task-files' } });

  fireEvent.click(screen.getByRole('button', { name: '打开单个文件' }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared', task: 'task-file' } });
});

it('injects live attention from active snapshot tasks into AgentHistoryDialog', async () => {
  navigate.mockClear();
  listRef.current = [
    { id: 'shared', title: '共享会话', updatedAt: '2026-01-02T00:00:00Z', attention: [] },
    { id: 'recent', title: '最近会话', updatedAt: '2026-01-01T00:00:00Z', attention: [] },
  ];
  snapshotRef.current = {
    conversation: { id: 'shared', title: '共享会话' },
    messages: [],
    tasks: [
      {
        id: 't-wait',
        status: 'waiting_confirmation',
        goalRevision: 1,
        proposals: [
          {
            id: 'p-1',
            status: 'pending',
            kind: 'document_edit',
            goalRevision: 1,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            summary: '待审修改',
          },
        ],
      },
    ],
  };
  const user = userEvent.setup();
  render(<AgentPanel onClose={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: '共享会话，会话菜单' }));
  await user.click(await screen.findByRole('menuitem', { name: '会话历史' }));
  const history = await screen.findByRole('dialog', { name: '会话历史' });
  const locateBtn = within(history).getByRole('button', { name: '1 项待你确认' });
  fireEvent.click(locateBtn);
  expect(navigate).toHaveBeenCalledWith({
    to: '/agent',
    search: { c: 'shared', task: 't-wait', proposal: 'p-1' },
  });
});

it('shows compact 概览 hub in companion panel when tasks exist, opens SubagentInspector locally, and expands trace to full page', async () => {
  navigate.mockClear();
  snapshotRef.current = {
    conversation: { id: 'shared', title: '共享会话' },
    messages: [],
    tasks: [
      {
        id: 'task-comp',
        toolCalls: 4,
        activeMillis: 12_000,
        delegatedTasks: [
          {
            id: 'child-comp',
            role: '深度检索',
            goal: '核对参考资料',
            status: 'succeeded',
            summary: '已核对完毕',
            durationMs: 4000,
          },
        ],
      },
    ],
  };
  delegatedTaskDetail.mockResolvedValue({
    task: snapshotRef.current.tasks[0]!.delegatedTasks[0],
    fullOutput: '核对正文结果',
    steps: [],
    materials: [],
  });

  const onClose = vi.fn();
  render(<AgentPanel onClose={onClose} />);
  const overviewBtn = screen.getByRole('button', { name: '概览' });
  fireEvent.click(overviewBtn);
  const dialog = await screen.findByRole('dialog', { name: '概览' });
  fireEvent.click(within(dialog).getByRole('button', { name: /深度检索/ }));
  expect(await screen.findByRole('button', { name: '返回对话' })).toBeVisible();
  expect(navigate).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const dialog2 = await screen.findByRole('dialog', { name: '概览' });
  fireEvent.click(within(dialog2).getByRole('button', { name: /执行轨迹/ }));
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'shared', task: 'task-comp' } });
  expect(onClose).toHaveBeenCalledTimes(1);
});
