import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentPanel } from '../../../../src/features/personal-agent/agent-panel';
import { useShellShortcuts } from '../../../../src/features/shell/use-shell-shortcuts';

const { navigate, select, create, delegatedTaskDetail, cancelDelegatedTask, compactConversation, snapshotRef } = vi.hoisted(() => ({
  navigate: vi.fn(),
  select: vi.fn(),
  create: vi.fn(),
  delegatedTaskDetail: vi.fn(),
  cancelDelegatedTask: vi.fn(),
  compactConversation: vi.fn(),
  snapshotRef: {
    current: {
      conversation: { title: '共享会话' },
      messages: [] as Record<string, any>[],
      tasks: [] as Record<string, any>[],
    },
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
    list: { data: [{ id: 'recent', title: '最近会话', updatedAt: '2026-01-01T00:00:00Z', attention: [] }] },
    select,
    create,
    delegatedTaskDetail,
    cancelDelegatedTask,
    compactConversation,
    compacting: false,
  }),
}));
vi.mock('../../../../src/features/personal-agent/conversation/agent-conversation', () => ({
  AgentConversation: ({ selection, onOpenDelegatedTask, externalStarter }: any) => (
    <div>
      <span>{selection?.text ?? '共享对话'}</span>
      {externalStarter?.text && <span data-testid="panel-starter">{externalStarter.text}</span>}
      <button type="button" onClick={() => onOpenDelegatedTask?.('task-sub', 'child-1')}>
        打开子任务卡片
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

it('shows conversation compaction trigger in the mini panel top bar and respects disabled/enabled states', async () => {
  snapshotRef.current = {
    conversation: { title: '共享会话' },
    messages: [],
    tasks: [],
  };
  const view = render(<AgentPanel onClose={vi.fn()} />);
  expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();
  view.unmount();

  compactConversation.mockReset().mockResolvedValue({
    id: 'comp-p1',
    conversationId: 'shared',
    messageId: 'msg-comp-p1',
    compactedTurns: 1,
    sourceChars: 2000,
    summaryChars: 200,
    instruction: null,
    summary: '## 面板压缩摘要',
    createdAt: '2026-12-04T10:05:00Z',
    sequence: 3,
  });
  snapshotRef.current = {
    conversation: { title: '共享会话' },
    messages: [],
    tasks: [
      {
        id: 'task-done',
        status: 'completed',
        createdAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:01:00Z',
      },
    ],
  };
  render(<AgentPanel onClose={vi.fn()} />);
  const trigger = screen.getByRole('button', { name: '压缩上下文' });
  expect(trigger).toBeEnabled();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: '开始压缩' }));
  await vi.waitFor(() => expect(compactConversation).toHaveBeenCalledWith(null));
});
