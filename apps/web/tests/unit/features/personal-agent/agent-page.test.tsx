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
    delegatedTaskDetail: undefined as
      | undefined
      | ((taskId: string, childId: string, afterStep?: number, signal?: AbortSignal) => Promise<unknown>),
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
  window.localStorage.removeItem('dontskb:agent:overview-rail-collapsed');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query !== '(min-width: 1280px)'),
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

it('keeps the top header free of ContextMeter and separate Info trigger (mounted in composer instead)', () => {
  render(<AgentPage c="url-id" />);
  expect(screen.queryByRole('button', { name: '会话用量' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /上下文占用/ })).not.toBeInTheDocument();
  expect(conversationProps.current?.agent).toBe(state);
});

it('keeps topbar clean with unified 概览 hub instead of single-winner toggles and never shows 工作台', () => {
  render(<AgentPage c="url-id" />);
  expect(screen.getByRole('button', { name: '概览' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /工作台|产物预览|变更审阅|文件与终端/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/工作台/)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /产物预览|变更审阅|文件与终端/ })).not.toBeInTheDocument();
});

it('keeps the conversation visible until opened from 概览 hub, including after new outputs arrive', async () => {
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

  // Open 概览 popover -> jump to 产物与文件
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const popover = await screen.findByRole('dialog', { name: '概览' });
  expect(within(popover).getByText('1 项产物')).toBeVisible();
  fireEvent.click(within(popover).getByRole('button', { name: /产物与文件/ }));
  expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();
  expect(screen.getByRole('button', { name: '概览' })).toHaveAttribute('data-overview-state', 'active');

  // Close via canvas header close button
  fireEvent.click(screen.getByRole('button', { name: '关闭产物预览' }));
  expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();

  state.snapshot.tasks = state.snapshot.tasks.map(task => ({
    ...task,
    workspaceOutputs: [
      ...task.workspaceOutputs,
      { ...task.workspaceOutputs[0], id: 'out-2', assetId: 'asset-2', relativePath: 'outputs/chart-2.html' },
    ],
  }));
  view.rerender(<AgentPage c="url-id" />);
  expect(screen.queryByRole('region', { name: '产物预览' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const popover2 = await screen.findByRole('dialog', { name: '概览' });
  expect(within(popover2).getByText('2 项产物')).toBeVisible();
  fireEvent.click(within(popover2).getByRole('button', { name: /产物与文件/ }));
  expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();
});

it('shows attention count in 概览 trigger when pending proposals exist and reflects files/trace accurately inside popover', async () => {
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
  const overviewBtn = screen.getByRole('button', { name: '概览，1 项待确认' });
  expect(overviewBtn).toHaveTextContent('概览 · 1');
  expect(overviewBtn).toHaveAttribute('data-overview-state', 'attention');
  fireEvent.click(overviewBtn);
  const dialog = await screen.findByRole('dialog', { name: '概览' });
  expect(within(dialog).getByText('待确认 1')).toBeVisible();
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
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const filesDialog = await screen.findByRole('dialog', { name: '概览' });
  expect(within(filesDialog).getByText('1 份文件')).toBeVisible();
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
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const dialog = await screen.findByRole('dialog', { name: '概览' });
  fireEvent.click(within(dialog).getByRole('button', { name: /产物与文件/ }));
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

it('shows running subagent status in 概览 trigger, triggers zero fetches on popover open, and loads delegated task detail strictly on demand', async () => {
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
  const overviewTrigger = screen.getByRole('button', { name: '概览，1 运行中' });
  expect(overviewTrigger).toHaveTextContent('概览 · 1 运行中');
  expect(readDetail).not.toHaveBeenCalled();

  // Opening 概览 popover triggers ZERO network fetches
  fireEvent.click(overviewTrigger);
  const dialog = await screen.findByRole('dialog', { name: '概览' });
  expect(within(dialog).getByText('子智能体')).toBeVisible();
  expect(readDetail).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: /知识调研/ }));
  expect(await screen.findByRole('region', { name: '子任务详情' })).toBeVisible();
  expect(readDetail).toHaveBeenCalledTimes(1);
  expect(readDetail).toHaveBeenCalledWith('task-sub', 'child-1', undefined, expect.any(AbortSignal));
  expect(conversationProps.current?.activeDelegatedTask).toEqual({ taskId: 'task-sub', childId: 'child-1' });
});

it('passes compaction state through agent prop to AgentConversation without cluttering top bar', () => {
  const compactConversation = vi.fn();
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
  expect(screen.queryByRole('button', { name: /上下文占用/ })).not.toBeInTheDocument();
  expect(conversationProps.current?.agent?.compactConversation).toBe(compactConversation);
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

it('does not refetch task workspace on tab switches and preserves mounted WorkspacePane across close/reopen', async () => {
  const workspaceApi = vi.fn(async () => ({
    files: [
      {
        path: 'outputs/chart.html',
        area: 'outputs' as const,
        fileName: 'chart.html',
        size: 512,
        contentType: 'text/html',
        assetId: 'asset-1',
        role: 'output' as const,
      },
    ],
    commands: [
      {
        callId: 'cmd-1',
        command: 'python plot.py',
        state: 'succeeded' as const,
        exitCode: 0,
        stdout: 'ok\n',
        stderr: '',
        durationMs: 120,
      },
    ],
  }));
  state.workspaceApi = workspaceApi;
  state.snapshot.tasks = [
    {
      id: 'task-1',
      modelRequests: 1,
      toolCalls: 2,
      activeMillis: 3000,
      sandbox: { status: 'idle', allowInternet: false, resumable: true },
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
      sandboxCommands: [{ callId: 'cmd-1', command: 'python plot.py', state: 'succeeded', exitCode: 0 }],
    },
  ];

  const { container } = render(<AgentPage c="url-id" />);
  // Opening 概览 popover itself must NOT fetch workspaceApi
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const popover = await screen.findByRole('dialog', { name: '概览' });
  expect(workspaceApi).not.toHaveBeenCalled();
  fireEvent.click(within(popover).getByRole('button', { name: /产物与文件/ }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(workspaceApi).toHaveBeenCalledTimes(1);
  const paneNode = container.querySelector('[data-agent-workspace-pane]')!;
  expect(paneNode).not.toBeNull();

  // Switching across Outputs / Files / Trace / Terminal does NOT re-trigger workspaceApi.
  fireEvent.mouseDown(screen.getByRole('tab', { name: /文件/ }));
  fireEvent.click(screen.getByRole('tab', { name: /文件/ }));
  fireEvent.mouseDown(screen.getByRole('tab', { name: '执行过程' }));
  fireEvent.click(screen.getByRole('tab', { name: '执行过程' }));
  fireEvent.mouseDown(screen.getByRole('tab', { name: /终端/ }));
  fireEvent.click(screen.getByRole('tab', { name: /终端/ }));
  expect(workspaceApi).toHaveBeenCalledTimes(1);

  // Closing via 概览 收起工作区 and reopening preserves the exact same WorkspacePane DOM node without refetching.
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const closeDialog = await screen.findByRole('dialog', { name: '概览' });
  fireEvent.click(within(closeDialog).getByRole('button', { name: '收起工作区' }));
  expect(screen.queryByRole('region', { name: '文件与终端' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const reopenDialog = await screen.findByRole('dialog', { name: '概览' });
  fireEvent.click(within(reopenDialog).getByRole('button', { name: /产物与文件/ }));
  expect(container.querySelector('[data-agent-workspace-pane]')).toBe(paneNode);
  expect(workspaceApi).toHaveBeenCalledTimes(1);
});
