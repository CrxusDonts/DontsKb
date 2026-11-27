import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({
  TaskRow: ({ task }: { task: { goal: string } }) => <div>{task.goal}</div>,
}));
beforeEach(() => localStorage.clear());

it('shows the effective account default on a new unbound conversation', () => {
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    conversationId: 'empty',
    snapshot: { conversation: { id: 'empty' }, tasks: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'default',
        items: [{ id: 'default', name: 'Deepseek-flash', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    chooseModel: vi.fn(),
    send: vi.fn(),
    busy: false,
  };
  const view = render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('Deepseek-flash');
  view.rerender(
    <AgentConversation
      agent={{ ...agent, conversationModel: { data: undefined } } as unknown as ReturnType<typeof usePersonalAgent>}
    />,
  );
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveAttribute('aria-busy', 'true');
  view.rerender(
    <AgentConversation
      agent={
        { ...agent, conversationModel: { data: { revision: 2, selection: null } } } as unknown as ReturnType<
          typeof usePersonalAgent
        >
      }
    />,
  );
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('选择模型');
});
it('shows switching inside the model control while allowing a message to be queued', () => {
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    conversationId: 'empty',
    snapshot: { conversation: { id: 'empty' }, tasks: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'a',
        items: [
          { id: 'a', name: '默认模型', enabled: true, archived: false },
          { id: 'b', name: '新模型', enabled: true, archived: false },
        ],
      },
    },
    conversationModel: { data: null },
    pendingModel: { selection: { profileId: 'b' } },
    modelBusy: true,
    modelError: null,
    chooseModel: vi.fn(),
    send: vi.fn(),
    busy: false,
  };
  render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  const control = screen.getByRole('button', { name: '选择会话模型' });
  expect(control).toHaveTextContent('新模型');
  expect(control).toHaveAttribute('aria-busy', 'true');
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '保留这条输入' } });
  expect(screen.getByRole('button', { name: '发送' })).toBeEnabled();
  expect(screen.queryByText(/尚未确认|核实模型切换/)).not.toBeInTheDocument();
});

it('keeps the selection source across page navigation and creates the conversation lazily on send', async () => {
  let finish!: (id: string) => void;
  const create = vi.fn(
    () =>
      new Promise<string>(resolve => {
        finish = resolve;
      }),
  );
  const send = vi.fn().mockResolvedValue(true);
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'model',
        items: [{ id: 'model', name: '绑定模型', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    create,
    send,
    busy: false,
  };
  const selection = { id: 'selection', text: '来自文章 A 的选区', from: 1, to: 8 };
  const props = { agent: agent as unknown as ReturnType<typeof usePersonalAgent>, selection };
  const view = render(
    <AgentConversation {...props} selection={undefined} currentDocument={{ id: 'A', title: '文章 A', revision: 1 }} />,
  );
  view.rerender(<AgentConversation {...props} currentDocument={{ id: 'A', title: '文章 A', revision: 1 }} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(create).not.toHaveBeenCalled();

  view.rerender(<AgentConversation {...props} currentDocument={{ id: 'B', title: '文章 B', revision: 1 }} />);
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible();
  expect(screen.getByRole('button', { name: '移除上下文 文章 A' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '移除上下文 文章 B' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('');

  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '解释这一段' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  await act(async () => finish('created'));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1]).toBe('> 来自文章 A 的选区\n\n解释这一段');
  expect(send.mock.calls[0]?.[2]).toMatchObject({ contexts: [{ id: 'A', title: '文章 A' }] });
  expect(send.mock.calls[0]?.[3]).toBe('created');
});

it('renders composer-first UI with capture context chip and contextual prompts without a splash modal', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const create = vi.fn().mockResolvedValue('card-conversation');
  const base = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'model',
        items: [{ id: 'model', name: '已配置模型', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    create,
    send,
    busy: false,
  };
  const currentCapture = { id: 'actual-card', title: '当前资料', revision: 7 };
  render(
    <AgentConversation
      agent={base as unknown as ReturnType<typeof usePersonalAgent>}
      currentCapture={currentCapture}
    />,
  );
  expect(screen.queryByRole('heading', { name: '整理这张卡片' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '开始整理' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  expect(screen.getByRole('button', { name: '移除卡片 当前资料' })).toBeVisible();
  expect(screen.getByRole('button', { name: '总结核心要点' })).toBeVisible();
  expect(screen.getByRole('button', { name: '检索相关笔记' })).toBeVisible();
  expect(screen.getByRole('button', { name: '起草一篇文章' })).toBeVisible();
  expect(screen.getByRole('button', { name: '提取行动项' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '起草一篇文章' }));
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('围绕这张卡片起草一篇文章');

  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1]).toBe('围绕这张卡片起草一篇文章');
  expect(send.mock.calls[0]?.[2]).toMatchObject({ captures: [{ id: 'actual-card', title: '当前资料' }] });
  expect(send.mock.calls[0]?.[2]?.workflow).toBeUndefined();
});

it('renders a centered hero composer on full-page zero-state without a conversationId, fills suggestions locally, and creates then sends on submit', async () => {
  const create = vi.fn().mockResolvedValue('created-hero-id');
  const send = vi.fn().mockResolvedValue(true);
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    catalog: {
      data: {
        revision: 2,
        defaultSource: 'personal',
        defaultProfileId: 'm1',
        items: [
          {
            id: 'm1',
            name: '默认模型',
            enabled: true,
            archived: false,
            revision: 1,
            configurationVersionId: 'v1',
          },
          {
            id: 'm2',
            name: '深度思考模型',
            enabled: true,
            archived: false,
            revision: 2,
            configurationVersionId: 'v2',
          },
        ],
      },
    },
    conversationModel: { data: undefined },
    chooseModel: vi.fn(),
    create,
    send,
    busy: false,
  };
  render(<AgentConversation layout="page" agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getByRole('heading', { name: '今天想完成什么？' })).toBeVisible();
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(textbox).toBeVisible();
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('默认模型');

  // Clicking a hero suggestion fills the draft locally without creating an empty conversation or sending.
  fireEvent.click(screen.getByRole('button', { name: '帮我整理收集箱里的卡片' }));
  await waitFor(() => expect(textbox).toHaveValue('帮我整理收集箱里的卡片'));
  expect(create).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();

  // Submitting directly creates the conversation first, then submits the first task to that new conversation.
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1]).toBe('帮我整理收集箱里的卡片');
  expect(send.mock.calls[0]?.[3]).toBe('created-hero-id');
});

it('preserves frozen draft and operationId across conversation switch when first send has unknown network result', async () => {
  let resolveSend!: (value: boolean | 'rejected') => void;
  const send = vi.fn(
    (..._args: unknown[]) =>
      new Promise<boolean | 'rejected'>(resolve => {
        resolveSend = resolve;
      }),
  );
  const catalog = {
    data: {
      revision: 2,
      defaultSource: 'personal',
      defaultProfileId: 'm1',
      items: [
        { id: 'm1', name: '默认模型', enabled: true, archived: false, revision: 1, configurationVersionId: 'v1' },
      ],
    },
  };
  let rerenderConversation!: (nextId: string) => void;
  const baseAgent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null as string | null,
    snapshot: null as { conversation: { id: string }; tasks: unknown[] } | null,
    catalog,
    conversationModel: { data: null },
    chooseModel: vi.fn(),
    pendingCreate: null,
    hasPendingCreate: () => false,
    send,
    busy: false,
    create: vi.fn(async (..._args: unknown[]) => {
      // Simulate real usePersonalAgent: selectConversation switches conversationId before create() resolves.
      rerenderConversation('created-net-fail');
      return 'created-net-fail';
    }),
  };

  const view = render(
    <AgentConversation layout="page" agent={baseAgent as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  rerenderConversation = nextId => {
    view.rerender(
      <AgentConversation
        layout="page"
        agent={
          {
            ...baseAgent,
            conversationId: nextId,
            snapshot: { conversation: { id: nextId }, tasks: [] },
          } as unknown as ReturnType<typeof usePersonalAgent>
        }
      />,
    );
  };

  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), {
    target: { value: '首条网络中断消息' },
  });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));

  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  const firstOperationId = send.mock.calls[0]?.[0];
  const nextDraft = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(screen.getByText('首条网络中断消息')).toBeVisible();
  expect(nextDraft).toHaveValue('');
  expect(nextDraft).not.toHaveAttribute('readonly');
  fireEvent.change(nextDraft, { target: { value: '下一条草稿' } });
  await act(async () => {
    resolveSend(false);
  });
  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeEnabled());
  expect(nextDraft).toHaveValue('下一条草稿');
  send.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[0]).toBe(firstOperationId);
  expect(nextDraft).toHaveValue('下一条草稿');
});

it('keeps draft text and unlocks editing on the new conversation when first send is explicitly rejected', async () => {
  const send = vi.fn().mockResolvedValue('rejected');
  const catalog = {
    data: {
      revision: 2,
      defaultSource: 'personal',
      defaultProfileId: 'm1',
      items: [
        { id: 'm1', name: '默认模型', enabled: true, archived: false, revision: 1, configurationVersionId: 'v1' },
      ],
    },
  };
  let rerenderConversation!: (nextId: string) => void;
  const baseAgent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null as string | null,
    snapshot: null as { conversation: { id: string }; tasks: unknown[] } | null,
    catalog,
    conversationModel: { data: null },
    chooseModel: vi.fn(),
    pendingCreate: null,
    hasPendingCreate: () => false,
    send,
    busy: false,
    create: vi.fn(async () => {
      rerenderConversation('created-rejected');
      return 'created-rejected';
    }),
  };

  const view = render(
    <AgentConversation layout="page" agent={baseAgent as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  rerenderConversation = nextId => {
    view.rerender(
      <AgentConversation
        layout="page"
        agent={
          {
            ...baseAgent,
            conversationId: nextId,
            snapshot: { conversation: { id: nextId }, tasks: [] },
          } as unknown as ReturnType<typeof usePersonalAgent>
        }
      />,
    );
  };

  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '需要修改后重发' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));

  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole('button', { name: '编辑并重发' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '编辑并重发' }));
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(textbox).toHaveValue('需要修改后重发');
  expect(textbox).not.toHaveAttribute('readonly');
});

it('unfreezes draft and keeps model control enabled when create() is explicitly rejected', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  const send = vi.fn();
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    catalog: {
      data: {
        revision: 2,
        defaultSource: 'personal',
        defaultProfileId: 'm1',
        items: [
          { id: 'm1', name: '默认模型', enabled: true, archived: false, revision: 1, configurationVersionId: 'v1' },
          { id: 'm2', name: '备用模型', enabled: true, archived: false, revision: 1, configurationVersionId: 'v2' },
        ],
      },
    },
    conversationModel: { data: undefined },
    chooseModel: vi.fn(),
    pendingCreate: null,
    hasPendingCreate: () => false,
    create,
    send,
    busy: false,
  };

  render(<AgentConversation layout="page" agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(textbox, { target: { value: '模型已变更的请求' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));

  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(send).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', { name: '编辑并重发' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '编辑并重发' }));
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('模型已变更的请求');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toBeEnabled();
});

it('keeps pendingCreate selection and replays the same operationId when create() fails with unknown network error', async () => {
  const pendingSelection = {
    source: 'personal' as const,
    profileId: 'm2',
    expectedRevision: 2,
    expectedModelVersion: 'v2',
    catalogRevision: 2,
  };
  let pendingCreate: { operationId: string; initialModelSelection?: typeof pendingSelection } | null = null;
  const send = vi.fn().mockResolvedValue(true);
  const catalog = {
    data: {
      revision: 2,
      defaultSource: 'personal',
      defaultProfileId: 'm1',
      items: [
        { id: 'm1', name: '默认模型', enabled: true, archived: false, revision: 1, configurationVersionId: 'v1' },
        { id: 'm2', name: '深度思考模型', enabled: true, archived: false, revision: 2, configurationVersionId: 'v2' },
      ],
    },
  };
  const create = vi.fn(async (..._args: unknown[]) => {
    if (!pendingCreate) {
      pendingCreate = { operationId: 'create-op-1', initialModelSelection: pendingSelection };
      return undefined;
    }
    pendingCreate = null;
    return 'recovered-conversation';
  });

  const makeAgent = () =>
    ({
      owner: 'owner',
      origin: 'http://localhost:5174',
      selectionReady: true,
      conversationId: null,
      snapshot: null,
      catalog,
      conversationModel: { data: undefined },
      chooseModel: vi.fn(),
      pendingCreate,
      hasPendingCreate: () => pendingCreate !== null,
      create,
      send,
      busy: false,
    }) as unknown as ReturnType<typeof usePersonalAgent>;

  const view = render(<AgentConversation layout="page" agent={makeAgent()} />);
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(textbox, { target: { value: '弱网下的首条消息' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));

  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  view.rerender(<AgentConversation layout="page" agent={makeAgent()} />);

  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeEnabled());
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).not.toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('深度思考模型');

  const pendingKey = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).find(key =>
    key?.startsWith('dontskb:personal-agent-pending-message:v1:'),
  );
  const firstOpId = (JSON.parse(localStorage.getItem(pendingKey!)!) as { operationId: string }).operationId;

  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[1]?.[0]).toEqual(pendingSelection);
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[0]).toBe(firstOpId);
  expect(send.mock.calls[0]?.[3]).toBe('recovered-conversation');
});

it('tracks explicit selection replacement metadata separately from manual quote text and keeps docked composer in panel mode', async () => {
  const manualAgent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    conversationId: 'c-manual',
    snapshot: { conversation: { id: 'c-manual' }, tasks: [{ id: 't-1', status: 'completed', goal: '> 手动引用' }] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send: vi.fn(),
    busy: false,
  };
  const view = render(
    <AgentConversation
      layout="panel"
      agent={manualAgent as unknown as ReturnType<typeof usePersonalAgent>}
      currentDocument={{ id: 'doc-1', title: 'Doc 1', revision: 1 }}
    />,
  );
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  view.unmount();

  const panelAgent = {
    ...manualAgent,
    conversationId: null,
    snapshot: null,
  };
  render(
    <AgentConversation
      layout="panel"
      agent={panelAgent as unknown as ReturnType<typeof usePersonalAgent>}
      currentDocument={{ id: 'doc-1', title: 'Doc 1', revision: 1 }}
    />,
  );
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  expect(screen.getByRole('button', { name: '总结这个页面' })).toBeVisible();
});

it('uses generous bottom clearance and >140px threshold before showing the jump-to-latest pill', () => {
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    conversationId: 'scroll-conv',
    snapshot: { conversation: { id: 'scroll-conv' }, tasks: [{ id: 't-1', status: 'completed', goal: 'hi' }] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send: vi.fn(),
    busy: false,
  };
  render(<AgentConversation layout="page" agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  const log = screen.getByRole('log', { name: 'Agent 对话' });
  expect(log).toHaveClass('pb-16');
  Object.defineProperties(log, {
    scrollHeight: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 300 },
  });
  // 100px from bottom (<= 140px) stays quiet
  log.scrollTop = 600;
  fireEvent.scroll(log);
  expect(screen.queryByRole('button', { name: '回到最新' })).not.toBeInTheDocument();

  // 200px from bottom (> 140px) reveals the pill
  log.scrollTop = 500;
  fireEvent.scroll(log);
  expect(screen.getByRole('button', { name: '回到最新' })).toBeVisible();
});

it('shows one bubble through a slow send, message event and task event without merging equal operations', async () => {
  let finish!: (value: boolean) => void;
  const send = vi.fn(
    (_operationId: string, ..._args: unknown[]) =>
      new Promise<boolean>(resolve => {
        finish = resolve;
      }),
  );
  const base = {
    owner: 'owner',
    origin: 'https://fixture.test',
    conversationId: 'c',
    busy: false,
    snapshot: { conversation: { id: 'c' }, tasks: [], messages: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send,
    chooseModel: vi.fn(),
  };
  const view = render(<AgentConversation agent={base as unknown as ReturnType<typeof usePersonalAgent>} />);
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '相同的文字' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  expect(screen.getAllByText('相同的文字')).toHaveLength(1);
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '下一条草稿' } });
  const operationId = send.mock.calls[0]![0] as string;
  const message = {
    id: 'message-1',
    operationId,
    conversationId: 'c',
    role: 'user',
    kind: 'user_input',
    content: '相同的文字',
    references: [],
    createdAt: new Date().toISOString(),
  };
  const snapshot = { conversation: { id: 'c' }, tasks: [], messages: [message] };
  view.rerender(<AgentConversation agent={{ ...base, snapshot } as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getAllByText('相同的文字')).toHaveLength(1);
  view.rerender(
    <AgentConversation
      agent={
        {
          ...base,
          snapshot: { ...snapshot, messages: [{ ...message, linkedTaskId: 'task-1' }] },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
    />,
  );
  expect(screen.getAllByText('相同的文字')).toHaveLength(1);
  const task = {
    id: 'task-1',
    triggerMessageId: 'message-1',
    goal: '相同的文字',
    status: 'queued',
    createdAt: new Date().toISOString(),
  };
  view.rerender(
    <AgentConversation
      agent={{ ...base, snapshot: { ...snapshot, tasks: [task] } } as unknown as ReturnType<typeof usePersonalAgent>}
    />,
  );
  expect(screen.getAllByText('相同的文字')).toHaveLength(1);
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('下一条草稿');
  const second = { ...message, id: 'message-2', operationId: 'different-operation' };
  view.rerender(
    <AgentConversation
      agent={
        { ...base, snapshot: { ...snapshot, tasks: [task], messages: [message, second] } } as unknown as ReturnType<
          typeof usePersonalAgent
        >
      }
    />,
  );
  expect(screen.getAllByText('相同的文字')).toHaveLength(2);
  await act(async () => finish(true));
});

it('recovers an uncertain send only in its own account and retries its original operation', async () => {
  const send = vi.fn((_operationId: string, ..._args: unknown[]) => Promise.resolve(false));
  const base = {
    owner: 'account-a',
    origin: 'https://fixture.test',
    conversationId: 'scope-c',
    busy: false,
    snapshot: { conversation: { id: 'scope-c' }, tasks: [], messages: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send,
    chooseModel: vi.fn(),
  };
  const view = render(<AgentConversation agent={base as unknown as ReturnType<typeof usePersonalAgent>} />);
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '需要核实' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeVisible());
  const operationId = send.mock.calls[0]![0];
  view.rerender(
    <AgentConversation agent={{ ...base, owner: 'account-b' } as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  expect(screen.queryByText('需要核实')).not.toBeInTheDocument();
  view.unmount();
  render(<AgentConversation agent={base as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getByText('需要核实')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]![0]).toBe(operationId);
});

it('stages two separate operations while the first HTTP request is delayed', async () => {
  const replies: ((value: boolean) => void)[] = [];
  const send = vi.fn(
    (_operationId: string, ..._args: unknown[]) =>
      new Promise<boolean>(resolve => {
        replies.push(resolve);
      }),
  );
  const agent = {
    owner: 'owner',
    origin: 'https://fixture.test',
    conversationId: 'c',
    busy: true,
    snapshot: { conversation: { id: 'c' }, tasks: [], messages: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send,
    chooseModel: vi.fn(),
  };
  const view = render(
    <AgentConversation agent={{ ...agent, busy: false } as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(input, { target: { value: '第一条' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  view.rerender(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '第二条' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![0]).not.toBe(send.mock.calls[1]![0]);
  expect(screen.getByText('第一条')).toBeVisible();
  expect(screen.getByText('第二条')).toBeVisible();
  await act(async () => {
    replies.forEach(resolve => resolve(true));
  });
});

it('lazily reads each outbox scope and reloads inactive scopes changed in another tab', () => {
  const agent = {
    owner: 'owner',
    origin: 'https://fixture.test',
    conversationId: 'a',
    busy: false,
    snapshot: { conversation: { id: 'a' }, tasks: [], messages: [] },
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send: vi.fn(),
    chooseModel: vi.fn(),
  };
  const keySpy = vi.spyOn(Storage.prototype, 'key');
  const view = render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  keySpy.mockClear();
  view.rerender(
    <AgentConversation
      agent={{ ...agent, snapshot: { ...agent.snapshot } } as unknown as ReturnType<typeof usePersonalAgent>}
    />,
  );
  expect(keySpy).not.toHaveBeenCalled();
  view.rerender(
    <AgentConversation
      agent={
        {
          ...agent,
          conversationId: 'b',
          snapshot: { ...agent.snapshot, conversation: { id: 'b' } },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
    />,
  );
  const scope = JSON.stringify([agent.origin, agent.owner, 'a']);
  const key = 'dontskb:personal-agent-pending-message:v1:' + JSON.stringify([scope, 'another-tab']);
  localStorage.setItem(
    key,
    JSON.stringify({
      operationId: 'another-tab',
      content: '另一个标签的消息',
      status: 'unconfirmed',
      createdAt: '2026-01-01T00:00:00Z',
    }),
  );
  act(() => window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage })));
  view.rerender(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getByText('另一个标签的消息')).toBeVisible();
  keySpy.mockRestore();
});

it('keeps the composer DOM identity across __new__ -> createdId without remounting and rotates on explicit switch', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const catalog = {
    data: {
      revision: 1,
      defaultSource: 'personal',
      defaultProfileId: 'm',
      items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
    },
  };
  let rerenderConv!: (nextId: string | null) => void;
  const base = {
    owner: 'owner',
    origin: 'https://fixture.test',
    selectionReady: true,
    conversationId: null as string | null,
    snapshot: null as { conversation: { id: string }; tasks: unknown[] } | null,
    catalog,
    conversationModel: { data: null },
    chooseModel: vi.fn(),
    pendingCreate: null,
    hasPendingCreate: () => false,
    send,
    busy: false,
    create: vi.fn(async () => {
      rerenderConv('created-zero-remount');
      return 'created-zero-remount';
    }),
  };
  const view = render(
    <AgentConversation layout="panel" agent={base as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  rerenderConv = nextId => {
    view.rerender(
      <AgentConversation
        layout="panel"
        agent={
          {
            ...base,
            conversationId: nextId,
            snapshot: nextId ? { conversation: { id: nextId }, tasks: [] } : null,
          } as unknown as ReturnType<typeof usePersonalAgent>
        }
      />,
    );
  };

  const initialTextarea = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(initialTextarea, { target: { value: '首条消息' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));

  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  const pendingBubble = screen.getByText('首条消息');
  expect(pendingBubble).toHaveClass('rounded-[20px]', 'bg-kb-subtle');
  expect(pendingBubble).not.toHaveClass('border');
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toBe(initialTextarea);

  // Explicit switch to another existing conversation rotates the session key
  rerenderConv('other-existing');
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).not.toBe(initialTextarea);
});

it('never shows Queue/Steer during waiting_confirmation while keeping Stop active, and shows it only for running/stopping', () => {
  const cancel = vi.fn();
  const base = {
    owner: 'owner',
    origin: 'https://fixture.test',
    conversationId: 'c-wait',
    busy: false,
    cancel,
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm',
        items: [{ id: 'm', name: 'M', enabled: true, archived: false }],
      },
    },
    conversationModel: { data: null },
    send: vi.fn(),
    chooseModel: vi.fn(),
    snapshot: {
      conversation: { id: 'c-wait' },
      tasks: [{ id: 't-wait', status: 'waiting_confirmation', goal: '等确认' }],
      messages: [],
    },
  };
  const view = render(<AgentConversation agent={base as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.queryByRole('group', { name: '发送方式' })).not.toBeInTheDocument();
  const stopBtn = screen.getByRole('button', { name: '停止' });
  fireEvent.click(stopBtn);
  expect(cancel).toHaveBeenCalledWith('t-wait');

  view.rerender(
    <AgentConversation
      agent={
        {
          ...base,
          snapshot: {
            conversation: { id: 'c-wait' },
            tasks: [{ id: 't-run', status: 'running', goal: '运行中' }],
            messages: [],
          },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
    />,
  );
  expect(screen.getByRole('group', { name: '发送方式' })).toBeVisible();
});
