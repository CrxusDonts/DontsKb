import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AgentPage from '../../../../src/features/personal-agent/agent-page';
import { OutputActionBar } from '../../../../src/features/personal-agent/workspace/output-action-bar';
import { matchMediaStub } from '../../../support/match-media';

const { navigate, hook, state, conversationProps } = vi.hoisted(() => ({
  navigate: vi.fn(),
  hook: vi.fn(),
  conversationProps: { current: null as Record<string, any> | null },
  state: {
    workspaceApi: undefined as undefined | ((id: string, signal: AbortSignal) => Promise<unknown>),
    delegatedTaskDetail: undefined as undefined | ((taskId: string, childId: string, afterStep?: number, signal?: AbortSignal) => Promise<unknown>),
    cancelDelegatedTask: undefined as undefined | ((taskId: string, childId: string) => Promise<unknown>),
    compactConversation: undefined as undefined | ((instruction?: string | null) => Promise<any>),
    compacting: false,
    conversationId: 'url-id',
    conversation: { id: 'url-id', title: '当前会话' },
    snapshot: {
      conversation: { id: 'url-id', title: '当前会话' },
      messages: [] as Record<string, any>[],
      tasks: [
        { id: 'task-1', modelRequests: 2, toolCalls: 3, activeMillis: 61000 },
        { id: 'task-2', modelRequests: 1, toolCalls: 2, activeMillis: 2000 },
      ] as Record<string, any>[],
    },
    list: { data: [], isPending: false },
    models: { data: [] },
    busy: false,
    select: vi.fn(),
    create: vi.fn(),
  },
}));
const contextReads = vi.hoisted(() => ({ capture: vi.fn(), document: vi.fn() }));
vi.mock('../../../../src/features/captures/capture-api', () => ({
  createCaptureApi: () => ({ get: contextReads.capture }),
}));
vi.mock('../../../../src/features/documents/use-document', () => ({
  createDocumentApi: () => ({ getDocument: contextReads.document }),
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
    return (
      <div>
        <span>共享对话</span>
        {props.recentConversations}
      </div>
    );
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
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(() => true),
  });
  state.conversationId = 'url-id';
  state.conversation = { id: 'url-id', title: '当前会话' };
  state.list.data = [];
  state.workspaceApi = undefined;
  state.delegatedTaskDetail = undefined;
  state.cancelDelegatedTask = undefined;
  state.compactConversation = undefined;
  state.compacting = false;
  state.snapshot.messages = [];
  state.snapshot.tasks = [
    { id: 'task-1', modelRequests: 2, toolCalls: 3, activeMillis: 61000 },
    { id: 'task-2', modelRequests: 1, toolCalls: 2, activeMillis: 2000 },
  ];
});

it('uses c as the selected conversation and navigates history through the URL', () => {
  render(<AgentPage c="url-id" />);
  expect(hook).toHaveBeenCalledWith('url-id', expect.any(Function));
  const select = hook.mock.calls[0]![1];
  select('other');
  expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: { c: 'other' } });
  expect(screen.getByRole('heading', { name: '当前会话' })).toBeVisible();
});

it('a new draft has no selected conversation and never redirects to a saved selection', () => {
  render(<AgentPage view="new" />);
  expect(hook).toHaveBeenCalledWith(null, expect.any(Function));
  expect(navigate).not.toHaveBeenCalled();
});

it('sums real task usage in the unified ContextMeter popover and removes the separate Info trigger', () => {
  render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('button', { name: '会话用量' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /上下文占用/ }));
  expect(screen.getByText('模型请求 3 次')).toBeVisible();
  expect(screen.getByText('工具调用 5 次')).toBeVisible();
  expect(screen.getByText('用时 01:03')).toBeVisible();
  expect(screen.getByText('2 次任务')).toBeVisible();
});

it('hides the right-pane toggle completely for pure Q&A tasks and never shows 工作台', () => {
  render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('button', { name: /工作台|产物预览|变更审阅|文件与终端/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/工作台/)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /产物预览|变更审阅|文件与终端/ })).not.toBeInTheDocument();
});

it('keeps the conversation visible until a file preview is requested, including after new outputs arrive', () => {
  state.snapshot.tasks = [
    {
      id: 'task-1',
      modelRequests: 1,
      toolCalls: 2,
      activeMillis: 5000,
      workspaceOutputs: [
        {
          id: 'out-1',
          relativePath: 'outputs/chart.html',
          workspacePath: '/home/user/workspace/outputs/chart.html',
          fileName: 'chart.html',
          role: 'output',
          contentType: 'text/html',
          size: 512,
          version: 1,
          sha256: 'a'.repeat(64),
          assetId: 'asset-1',
          sourceKind: 'explicit',
        },
      ],
    },
  ];
  const view = render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '打开产物预览' }));
  const expandedToggle = screen.getByRole('button', { name: '收起产物预览' });
  expect(expandedToggle).toHaveAttribute('aria-expanded', 'true');
  expect(expandedToggle).toHaveTextContent('产物 · 1');
  expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();

  // Close via canvas header close button
  fireEvent.click(screen.getByRole('button', { name: '关闭产物预览' }));
  expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();
  const collapsedToggle = screen.getByRole('button', { name: '打开产物预览' });
  expect(collapsedToggle).toHaveAttribute('aria-expanded', 'false');
  expect(collapsedToggle).toHaveTextContent('产物 · 1');

  state.snapshot.tasks = state.snapshot.tasks.map(task => ({
    ...task,
    workspaceOutputs: [
      ...task.workspaceOutputs,
      { ...task.workspaceOutputs[0], id: 'out-2', assetId: 'asset-2', relativePath: 'outputs/chart-2.html' },
    ],
  }));
  view.rerender(<AgentPage c="url-id" />);
  expect(collapsedToggle).toHaveTextContent('产物 · 2');
  expect(collapsedToggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();

  fireEvent.click(collapsedToggle);
  expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();
});

it('shows semantic 审阅 · N pill when only document proposals exist and 文件 · N when only sandbox files exist', () => {
  state.snapshot.tasks = [
    {
      id: 'task-proposal',
      modelRequests: 1,
      toolCalls: 1,
      activeMillis: 2000,
      proposals: [
        {
          id: 'prop-1',
          taskId: 'task-proposal',
          kind: 'document_edit',
          status: 'pending',
          summary: '更新架构说明',
        },
      ],
    },
  ];
  const view = render(<AgentPage c="url-id" />);
  const reviewToggle = screen.getByRole('button', { name: '打开变更审阅' });
  expect(reviewToggle).toHaveTextContent('审阅 · 1');
  expect(reviewToggle).toHaveAttribute('aria-expanded', 'false');
  view.unmount();

  state.snapshot.tasks = [
    {
      id: 'task-files',
      modelRequests: 1,
      toolCalls: 1,
      activeMillis: 2000,
      workspaceOutputs: [
        {
          id: 'src-1',
          relativePath: 'draw_arch.py',
          workspacePath: '/home/user/workspace/draw_arch.py',
          fileName: 'draw_arch.py',
          role: 'source',
          contentType: 'text/x-python',
          size: 128,
          sha256: 'b'.repeat(64),
          assetId: 'asset-py',
          sourceKind: 'auto_scan',
        },
      ],
    },
  ];
  render(<AgentPage c="url-id" />);
  const filesToggle = screen.getByRole('button', { name: '打开文件与终端' });
  expect(filesToggle).toHaveTextContent('文件 · 1');
});

it('opens the canvas on the files view when onOpenWorkspaceFile is triggered for a script path', async () => {
  render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('region', { name: '文件与终端' })).not.toBeInTheDocument();
  await act(async () => {
    conversationProps.current?.onOpenWorkspaceFile?.('task-1', 'draw_arch.py');
  });
  expect(screen.getByRole('region', { name: '文件与终端' })).toBeVisible();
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
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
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
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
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

it('retries a failed task workspace read without presenting an empty file list', async () => {
  let fail!: () => void;
  const workspace = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(new Error('offline'));
        }),
    )
    .mockResolvedValueOnce({ files: [], commands: [] });
  state.workspaceApi = workspace;
  state.snapshot.tasks = [
    { id: 'task-files', modelRequests: 1, toolCalls: 1, activeMillis: 100, sandbox: { status: 'idle' } },
  ];
  render(<AgentPage c="url-id" />);
  fireEvent.click(screen.getByRole('button', { name: '打开文件与终端' }));
  expect(screen.getByText('正在同步文件列表…')).toBeVisible();
  await act(async () => fail());
  expect(screen.getByRole('alert')).toHaveTextContent('无法读取任务工作区');
  expect(screen.queryByText('尚无文件记录')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重新读取工作区' }));
  expect(await screen.findByText('尚无文件记录')).toBeVisible();
});

it.each(['capture', 'document'] as const)('opens a %s deep link only after its context is available', async kind => {
  let fail!: () => void;
  const read = contextReads[kind];
  read
    .mockReset()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(Error('offline'));
        }),
    )
    .mockResolvedValueOnce({ id: 'linked', displayTitle: '关联内容', title: '关联内容', revision: 7 });
  render(<AgentPage {...(kind === 'capture' ? { captureId: 'linked' } : { docId: 'linked' })} />);
  expect(screen.getByText('正在读取关联内容…')).toBeInTheDocument();
  expect(screen.queryByText('共享对话')).not.toBeInTheDocument();
  await act(async () => fail());
  expect(screen.getByRole('alert')).toHaveTextContent('无法读取关联内容');
  fireEvent.click(screen.getByRole('button', { name: '重试读取关联内容' }));
  expect(await screen.findByText('共享对话')).toBeVisible();
  expect(conversationProps.current?.[kind === 'capture' ? 'currentCapture' : 'currentDocument']).toEqual({
    id: 'linked',
    title: '关联内容',
    revision: 7,
  });
});

it('shows 子任务 · N pill and loads delegated task detail strictly on demand when opened from conversation', async () => {
  const readDetail = vi.fn().mockResolvedValue({
    task: {
      id: 'child-1',
      role: '知识调研',
      goal: '通读架构笔记',
      status: 'running',
      iterationCount: 2,
      maxIterations: 12,
      traceVersion: 1,
    },
    steps: [],
    materials: [],
  });
  state.delegatedTaskDetail = readDetail;
  state.snapshot.tasks = [
    {
      id: 'task-sub',
      modelRequests: 1,
      toolCalls: 1,
      activeMillis: 1000,
      delegatedTasks: [
        {
          id: 'child-1',
          role: '知识调研',
          goal: '通读架构笔记',
          status: 'running',
          iterationCount: 2,
          maxIterations: 12,
          traceVersion: 1,
        },
        {
          id: 'child-2',
          role: '内容审阅',
          goal: '审阅初稿',
          status: 'succeeded',
          summary: '结构清晰',
        },
      ],
    },
  ];

  render(<AgentPage c="url-id" />);
  const toggle = screen.getByRole('button', { name: '打开子任务' });
  expect(toggle).toHaveTextContent('子任务 · 2');
  expect(readDetail).not.toHaveBeenCalled();

  act(() => {
    conversationProps.current?.onOpenDelegatedTask?.('task-sub', 'child-1');
  });
  expect(await screen.findByRole('region', { name: '子任务详情' })).toBeVisible();
  expect(readDetail).toHaveBeenCalledTimes(1);
  expect(readDetail).toHaveBeenCalledWith('task-sub', 'child-1', undefined, expect.any(AbortSignal));
  expect(conversationProps.current?.activeDelegatedTask).toEqual({ taskId: 'task-sub', childId: 'child-1' });
});

it('exposes conversation compaction popover in top bar and forwards optional focus instruction', async () => {
  const compactConversation = vi.fn().mockResolvedValue({
    id: 'comp-1',
    conversationId: 'url-id',
    messageId: 'msg-comp-1',
    compactedTurns: 2,
    sourceChars: 4000,
    summaryChars: 300,
    instruction: '保留接口决策',
    summary: '## 摘要',
    createdAt: '2026-12-04T10:05:00Z',
    sequence: 5,
  });
  state.compactConversation = compactConversation;
  state.snapshot.tasks = [
    {
      id: 'task-1',
      status: 'completed',
      modelRequests: 2,
      toolCalls: 3,
      activeMillis: 61000,
      createdAt: '2026-12-04T10:00:00Z',
      updatedAt: '2026-12-04T10:01:00Z',
    },
  ];
  render(<AgentPage c="url-id" />);
  const trigger = screen.getByRole('button', { name: /上下文占用/ });
  expect(trigger).toBeEnabled();
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText('保留重点（可选）'), { target: { value: '保留接口决策' } });
  fireEvent.click(screen.getByRole('button', { name: '压缩上下文' }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(compactConversation).toHaveBeenCalledWith('保留接口决策');
});

it('renders calm home header and trims resume rows to 2 on desktop (prioritizing approvals) and 3 on mobile', () => {
  state.conversationId = null as unknown as string;
  state.conversation = null as unknown as { id: string; title: string };
  state.snapshot.tasks = [];
  state.snapshot.messages = [];
  state.list.data = [
    {
      id: 'c-latest',
      title: '最新普通会话',
      updatedAt: '2026-12-04T12:00:00Z',
      createdAt: '2026-12-04T11:00:00Z',
      sequence: 1,
      attention: [],
    },
    {
      id: 'c-second',
      title: '第二条普通会话',
      updatedAt: '2026-12-04T11:00:00Z',
      createdAt: '2026-12-04T10:00:00Z',
      sequence: 1,
      attention: [],
    },
    {
      id: 'c-third',
      title: '第三条普通会话',
      updatedAt: '2026-12-04T10:00:00Z',
      createdAt: '2026-12-04T09:00:00Z',
      sequence: 1,
      attention: [],
    },
    {
      id: 'c-approval',
      title: '有待确认提案的会话',
      updatedAt: '2026-12-01T08:00:00Z',
      createdAt: '2026-12-01T07:00:00Z',
      sequence: 1,
      attention: [{ kind: 'approval', taskId: 't-1', proposalId: 'p-1', title: '更新笔记', status: 'pending' }],
    },
  ] as never[];

  const view = render(<AgentPage />);
  const banner = screen.getByRole('banner');
  expect(within(banner).getByRole('heading', { name: '新对话' })).toBeVisible();
  expect(within(banner).getByRole('button', { name: '定时任务' })).toBeVisible();
  fireEvent.click(within(banner).getByRole('button', { name: 'Agent 设置' }));
  expect(navigate).toHaveBeenCalledWith({
    to: '/settings',
    search: { section: 'agent', returnTo: '/agent' },
  });

  const resumeRegion = screen.getByRole('region', { name: '继续最近对话' });
  const desktopRows = within(resumeRegion).getAllByRole('button');
  expect(desktopRows).toHaveLength(2);
  expect(desktopRows[0]).toHaveTextContent('有待确认提案的会话');
  expect(desktopRows[0]).toHaveTextContent('待确认');
  expect(desktopRows[1]).toHaveTextContent('最新普通会话');
  expect(within(resumeRegion).queryByText('第二条普通会话')).not.toBeInTheDocument();

  view.unmount();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(() => false),
  });
  render(<AgentPage />);
  const mobileRegion = screen.getByRole('region', { name: '继续最近对话' });
  const mobileRows = within(mobileRegion).getAllByRole('button');
  expect(mobileRows).toHaveLength(3);
  expect(mobileRows[0]).toHaveTextContent('有待确认提案的会话');
  expect(mobileRows[0]).toHaveTextContent('待确认');
});
