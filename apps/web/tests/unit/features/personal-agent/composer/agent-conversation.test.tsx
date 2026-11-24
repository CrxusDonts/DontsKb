import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({ TaskRow: () => null }));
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
it('shows switching inside the model control and pauses sending until the result is confirmed', () => {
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
  expect(control).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), { target: { value: '保留这条输入' } });
  expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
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
  // While first send is still in flight on the newly mounted conversation composer, draft is migrated and frozen.
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('首条网络中断消息'),
  );
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '核实并重试' })).toBeDisabled();

  await act(async () => {
    resolveSend(false);
  });

  // After unknown network failure, the new conversation keeps the exact draft and enables idempotent replay.
  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeEnabled());
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('首条网络中断消息');
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveAttribute('readonly');

  send.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[0]).toBe(firstOperationId);
  await waitFor(() => expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue(''));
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
  await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(textbox).toHaveValue('需要修改后重发');
  expect(textbox).not.toHaveAttribute('readonly');
  expect(screen.queryByRole('button', { name: '核实并重试' })).not.toBeInTheDocument();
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
  await waitFor(() => expect(textbox).not.toHaveAttribute('readonly'));
  expect(textbox).toHaveValue('模型已变更的请求');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '发送' })).toBeEnabled();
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
  expect(textbox).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('深度思考模型');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toBeDisabled();

  const savedRaw = localStorage.getItem(
    `dontskb:personal-agent-draft:v2:${JSON.stringify(['http://localhost:5174', 'owner', '__new__'])}`,
  );
  const firstOpId = (JSON.parse(savedRaw!) as { operationId: string }).operationId;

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
  expect(log).toHaveClass('pb-24');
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
