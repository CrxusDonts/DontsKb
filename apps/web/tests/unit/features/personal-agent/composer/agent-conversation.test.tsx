import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  readAgentDraft,
  writeAgentDraft,
} from '../../../../../src/features/personal-agent/composer/agent-draft-storage';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import {
  readPendingMessages,
  writePendingMessage,
} from '../../../../../src/features/personal-agent/runtime/pending-messages';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({
  TaskRow: ({
    task,
    cancel,
  }: {
    task: { goal: string; status: string; canManageQueuedTask?: boolean };
    cancel: (task: unknown) => Promise<void>;
  }) => (
    <div>
      {task.goal}
      {task.status === 'queued' && task.canManageQueuedTask && (
        <button type="button" onClick={() => void cancel(task)}>
          撤销
        </button>
      )}
    </div>
  ),
}));
beforeEach(() => localStorage.clear());

type Create = ReturnType<typeof usePersonalAgent>['create'];

function createReceipt(id: string, select?: (id: string) => void): Create {
  return async (_selection, handoff) => {
    if (!handoff(id)) return undefined;
    select?.(id);
    return id;
  };
}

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

function articleChat() {
  const send = vi.fn().mockResolvedValue(true);
  const agent = {
    origin: 'http://localhost:5174',
    owner: 'owner',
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
    create: vi.fn(createReceipt('created')),
    send,
    busy: false,
  };
  const scope = JSON.stringify([agent.origin, agent.owner, '__new__']);
  return { agent: agent as unknown as ReturnType<typeof usePersonalAgent>, scope, send };
}

const articleA = { id: 'a', title: '商城', revision: 2 };
const articleB = { id: 'b', title: '外卖', revision: 4 };

it('follows the page before typing, then sends only the visible article and keeps the goal verbatim', async () => {
  const { agent, scope, send } = articleChat();
  const view = render(<AgentConversation agent={agent} currentDocument={articleA} />);
  expect(screen.getByRole('button', { name: '移除上下文 商城' })).toBeVisible();
  expect(readAgentDraft(scope)).toEqual({ text: '' });
  view.rerender(<AgentConversation agent={agent} currentDocument={articleB} />);
  expect(screen.getByRole('button', { name: '移除上下文 外卖' })).toBeVisible();
  const question = '这篇笔记说失败后重试几次？';
  fireEvent.change(screen.getByRole('textbox'), { target: { value: question } });
  view.rerender(<AgentConversation agent={agent} currentDocument={articleA} />);
  expect(screen.queryByRole('button', { name: '移除上下文 商城' })).toBeNull();
  expect(screen.getByRole('button', { name: '移除上下文 外卖' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1]).toBe(question);
  expect(send.mock.calls[0]?.[2]?.contexts).toEqual([articleB]);
});

it('keeps the page detached across a reload and when using a suggestion', async () => {
  const { agent, send } = articleChat();
  const first = render(<AgentConversation agent={agent} currentDocument={articleA} />);
  fireEvent.click(screen.getByRole('button', { name: '移除上下文 商城' }));
  first.unmount();
  render(<AgentConversation agent={agent} currentDocument={articleA} />);
  expect(screen.getByRole('button', { name: '附加当前文章' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '总结当前页面' }));
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[2]?.contexts).toEqual([]);
});

it('does not reinterpret a restored generic draft as an article request', () => {
  const { agent, scope } = articleChat();
  writeAgentDraft(scope, { text: '介绍一下退避算法' });
  render(<AgentConversation agent={agent} currentDocument={articleA} />);
  expect(screen.getByRole('textbox')).toHaveValue('介绍一下退避算法');
  expect(screen.getByRole('button', { name: '附加当前文章' })).toBeVisible();
  expect(readAgentDraft(scope)).toEqual({ text: '介绍一下退避算法' });
});

it('keeps the selection source across page navigation and creates the conversation lazily on send', async () => {
  let finish!: (id: string) => void;
  const create = vi.fn<Create>(
    (_selection, handoff) =>
      new Promise(resolve => {
        finish = id => resolve(handoff(id) ? id : undefined);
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
  const create = vi.fn(createReceipt('card-conversation'));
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
  const create = vi.fn(createReceipt('created-hero-id'));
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
  expect(screen.getByRole('heading', { name: '新对话' })).toBeVisible();
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(textbox).toBeVisible();
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('默认模型');

  // Clicking a hero suggestion fills the draft locally without creating an empty conversation or sending.
  fireEvent.click(screen.getByRole('button', { name: '整理收集箱' }));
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
    create: vi.fn(createReceipt('created-net-fail', id => rerenderConversation(id))),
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
  await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeEnabled());
  expect(nextDraft).toHaveValue('下一条草稿');
  send.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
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
    create: vi.fn(createReceipt('created-rejected', id => rerenderConversation(id))),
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
  await waitFor(() => expect(screen.getByRole('button', { name: '编辑重发' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '编辑重发' }));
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
  await waitFor(() => expect(screen.getByRole('button', { name: '编辑重发' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '编辑重发' }));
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
  const create = vi.fn<Create>(async (_selection, handoff) => {
    if (!pendingCreate) {
      pendingCreate = { operationId: 'create-op-1', initialModelSelection: pendingSelection };
      return undefined;
    }
    if (!handoff('recovered-conversation')) return undefined;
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

  await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeEnabled());
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).not.toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('深度思考模型');

  const pendingKey = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).find(key =>
    key?.startsWith('dontskb:personal-agent-pending-message:v1:'),
  );
  const firstOpId = (JSON.parse(localStorage.getItem(pendingKey!)!) as { operationId: string }).operationId;

  fireEvent.click(screen.getByRole('button', { name: '重试' }));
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
  expect(screen.getByRole('button', { name: '总结当前页面' })).toBeVisible();
});

it('shows jump-to-latest only when outside the bottom follow tolerance', () => {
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
  Object.defineProperties(log, {
    scrollHeight: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 300 },
  });
  // The tolerance covers fractional pixel rounding at the bottom.
  log.scrollTop = 698;
  fireEvent.scroll(log);
  expect(screen.queryByRole('button', { name: '回到最新' })).not.toBeInTheDocument();

  log.scrollTop = 620;
  fireEvent.scroll(log);
  expect(screen.getByRole('button', { name: '回到最新' })).toBeVisible();
  log.scrollTop = 700;
  fireEvent.scroll(log);
  expect(screen.queryByRole('button', { name: '回到最新' })).not.toBeInTheDocument();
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
  await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeVisible());
  const operationId = send.mock.calls[0]![0];
  view.rerender(
    <AgentConversation agent={{ ...base, owner: 'account-b' } as unknown as ReturnType<typeof usePersonalAgent>} />,
  );
  expect(screen.queryByText('需要核实')).not.toBeInTheDocument();
  view.unmount();
  render(<AgentConversation agent={base as unknown as ReturnType<typeof usePersonalAgent>} />);
  expect(screen.getByText('需要核实')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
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
    create: vi.fn(createReceipt('created-zero-remount', id => rerenderConv(id))),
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
  expect(pendingBubble.closest('[data-slot=message]')).toHaveAttribute('data-from', 'user');
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toBe(initialTextarea);

  // Explicit switch to another existing conversation rotates the session key
  rerenderConv('other-existing');
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).not.toBe(initialTextarea);
});

it.each(['occupied draft', 'changed message', 'failed write'] as const)(
  'keeps saved data during the first-send handoff with an %s',
  async condition => {
    const origin = 'https://fixture.test';
    const owner = 'owner';
    const id = 'created-handoff';
    const sourceScope = JSON.stringify([origin, owner, '__new__']);
    const targetScope = JSON.stringify([origin, owner, id]);
    const send = vi.fn().mockResolvedValue(true);
    let submitReceipt!: () => void;
    const create = vi.fn<Create>(
      (_selection, handoff) =>
        new Promise(resolve => {
          submitReceipt = () => {
            try {
              resolve(handoff(id) ? id : undefined);
            } catch {
              resolve(undefined);
            }
          };
        }),
    );
    const agent = {
      owner,
      origin,
      selectionReady: true,
      conversationId: null,
      snapshot: null,
      catalog: {
        data: {
          revision: 1,
          defaultSource: 'personal',
          defaultProfileId: 'model',
          items: [{ id: 'model', name: '默认模型', enabled: true, archived: false }],
        },
      },
      conversationModel: { data: null },
      create,
      send,
      busy: false,
      pendingCreate: null,
      hasPendingCreate: () => true,
    };
    render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(input, { target: { value: '原始消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    fireEvent.change(input, { target: { value: '创建期间输入的后续草稿' } });

    let restoreStorage: (() => void) | undefined;
    if (condition === 'occupied draft') writeAgentDraft(targetScope, { text: '已有目标草稿' });
    if (condition === 'changed message') {
      const [pending] = readPendingMessages(sourceScope);
      writePendingMessage(sourceScope, { ...pending!, content: '其他窗口修改过的原消息' });
    }
    if (condition === 'failed write') {
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Full', 'QuotaExceededError');
      });
      restoreStorage = () => spy.mockRestore();
    }
    try {
      await act(async () => submitReceipt());
      expect(readAgentDraft(sourceScope).text).toBe('创建期间输入的后续草稿');
      if (condition === 'occupied draft') {
        expect(readAgentDraft(targetScope).text).toBe('已有目标草稿');
        expect(send).toHaveBeenCalledWith(
          expect.any(String),
          '原始消息',
          expect.objectContaining({
            executionInputs: { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          }),
          id,
        );
        expect(readPendingMessages(sourceScope)).toEqual([]);
      } else {
        expect(send).not.toHaveBeenCalled();
        expect(readPendingMessages(targetScope)).toEqual([]);
        expect(readAgentDraft(targetScope).text).toBe('');
        await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeEnabled());
        expect(readPendingMessages(sourceScope)[0]?.content).toBe(
          condition === 'changed message' ? '其他窗口修改过的原消息' : '原始消息',
        );
      }
    } finally {
      restoreStorage?.();
    }
  },
);

it('offers plain-text supplementation during a running task and keeps Stop available during approval', () => {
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
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '补充内容' } });
  expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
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
  expect(screen.getByRole('button', { name: '补充到当前任务' })).toBeVisible();
});

it('projects only waiting new tasks into FIFO and suppresses removed or applied tasks with their trigger messages', () => {
  const task = (id: string, goal: string, status: string, createdAt: string, more = {}) => ({
    id,
    goal,
    status,
    createdAt,
    triggerMessageId: 'message-' + id,
    ...more,
  });
  const running = task('active', '正在执行', 'running', '2026-12-01T00:00:00Z');
  const next = task('b', '下一项', 'queued', '2026-12-01T00:00:01Z', {
    canManageQueuedTask: true,
    canApplyQueuedText: true,
  });
  const last = task('c', '带附件的后续项', 'queued', next.createdAt, { canManageQueuedTask: true });
  const workflow = task('workflow', '工作流等待中', 'queued', next.createdAt, {
    workflow: { type: 'organize_capture' },
  });
  const removed = task('removed', '被移除的请求', 'cancelled', next.createdAt, { queueDisposition: 'removed' });
  const applied = task('applied', '已并入的请求', 'cancelled', next.createdAt, { queueDisposition: 'applied' });
  const list = [running, last, next, removed, workflow, applied];
  const messages = list.map(({ triggerMessageId: id, goal, createdAt }) => ({
    id,
    role: 'user',
    content: goal,
    createdAt,
  }));
  const view = ({ active, first }: { active: typeof running; first: typeof next }) => (
    <AgentConversation
      agent={
        {
          owner: 'owner',
          origin: 'http://localhost:5174',
          conversationId: 'c-queue',
          catalog: { data: { items: [{ id: 'm', name: 'M', enabled: true, archived: false }] } },
          conversationModel: { data: null },
          busy: false,
          pendingEdit: () => null,
          pendingQueueAction: () => null,
          snapshot: {
            conversation: { id: 'c-queue' },
            tasks: [active, last, first, removed, workflow, applied],
            messages,
          },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
    />
  );
  const rendered = render(view({ active: running, first: next }));
  const queue = within(screen.getByRole('region', { name: '待处理任务' }));
  const timeline = within(screen.getByRole('log', { name: 'Agent 对话' }));
  const entries = queue.getAllByRole('listitem');
  expect(entries.map(entry => entry.getAttribute('aria-label'))).toEqual([next.goal, last.goal]);
  expect(within(entries[0]!).getByRole('button', { name: '补充到当前任务' })).toBeVisible();
  expect(within(entries[1]!).queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
  expect(timeline.queryByText(next.goal)).not.toBeInTheDocument();
  expect(timeline.getByText(workflow.goal)).toBeVisible();
  expect(screen.queryByText(removed.goal)).not.toBeInTheDocument();
  expect(screen.queryByText(applied.goal)).not.toBeInTheDocument();

  rendered.rerender(view({ active: { ...running, status: 'completed' }, first: next }));
  expect(timeline.getByText(next.goal)).toBeVisible();
  expect(queue.getAllByRole('listitem').map(entry => entry.getAttribute('aria-label'))).toEqual([last.goal]);
});

it('binds a launching task withdrawal to its queued revision and stops only the running task', async () => {
  const launch = {
    id: 'launch',
    goal: '首项启动中',
    goalRevision: 7,
    status: 'queued',
    createdAt: '2026-12-01T00:00:00Z',
    canManageQueuedTask: true,
  };
  const second = { ...launch, id: 'second', goal: '后续任务', createdAt: '2026-12-01T00:00:01Z' };
  const cancel = vi.fn();
  const taskQueueAction = vi
    .fn()
    .mockResolvedValueOnce('unknown')
    .mockResolvedValueOnce('unknown')
    .mockResolvedValueOnce('rejected');
  const view = (first = launch) => (
    <AgentConversation
      agent={
        {
          owner: 'owner',
          origin: 'https://fixture.test',
          conversationId: 'queued',
          busy: false,
          cancel,
          taskQueueAction,
          pendingQueueAction: () => null,
          pendingEdit: () => null,
          snapshot: { conversation: { id: 'queued' }, tasks: [first, second], messages: [] },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
    />
  );
  const rendered = render(view());
  const timeline = within(screen.getByRole('log', { name: 'Agent 对话' }));
  expect(timeline.getByText(launch.goal)).toBeVisible();
  expect(timeline.queryByText(second.goal)).not.toBeInTheDocument();
  fireEvent.click(timeline.getByRole('button', { name: '撤销' }));
  await screen.findByText('撤销尚未确认，请重试核实。');
  expect(taskQueueAction).toHaveBeenCalledWith(launch, 'withdraw');
  expect(cancel).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '撤销排队' }));
  await screen.findByText('撤销尚未确认，请重试核实。');
  expect(taskQueueAction.mock.calls).toEqual([
    [launch, 'withdraw'],
    [launch, 'withdraw'],
  ]);
  expect(cancel).not.toHaveBeenCalled();

  rendered.rerender(view({ ...launch, status: 'running', goalRevision: 8, canManageQueuedTask: false }));
  fireEvent.click(screen.getByRole('button', { name: '重试撤销' }));
  await screen.findByText('任务已变化，未能撤销排队。');
  expect(taskQueueAction.mock.calls[2]).toEqual([launch, 'withdraw']);
  expect(cancel).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '停止' }));
  expect(cancel.mock.calls).toEqual([[launch.id]]);
  expect(taskQueueAction).toHaveBeenCalledTimes(3);
});

it('freezes the device time zone with the original pending submission across retries', async () => {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  const zone = vi
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ ...resolved, timeZone: 'Asia/Shanghai' });
  try {
    const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const agent = {
      owner: 'owner',
      origin: 'http://localhost:5174',
      conversationId: 'chat',
      snapshot: { tasks: [] },
      catalog: {
        data: {
          revision: 1,
          defaultSource: 'personal',
          defaultProfileId: 'm',
          items: [{ id: 'm', name: '默认模型', enabled: true, archived: false }],
        },
      },
      conversationModel: { data: null },
      send,
      busy: false,
    };
    render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
    fireEvent.change(screen.getByRole('textbox', { name: '给 Agent 发送消息' }), {
      target: { value: '明天早上提醒我' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await screen.findByRole('button', { name: '重试' });
    zone.mockReturnValue({ ...resolved, timeZone: 'America/New_York' });
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[0]?.[2]).toMatchObject({ executionInputs: { timeZone: 'Asia/Shanghai' } });
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  } finally {
    zone.mockRestore();
  }
});

it('asks for confirmation before overwriting a non-empty draft when editing a failed message', async () => {
  const prevShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const prevClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
  try {
    const scope = JSON.stringify(['http://localhost:5174', 'owner', 'chat']);
    writePendingMessage(scope, {
      operationId: 'op-rej',
      content: '需要重新编辑的原消息',
      status: 'rejected',
      errorReason: '请求内容不合法，请检查后重发',
      createdAt: '2026-12-04T00:00:00Z',
    });
    const agent = {
      owner: 'owner',
      origin: 'http://localhost:5174',
      conversationId: 'chat',
      snapshot: { conversation: { id: 'chat' }, tasks: [], messages: [] },
      catalog: {
        data: {
          revision: 1,
          defaultSource: 'personal',
          defaultProfileId: 'm',
          items: [{ id: 'm', name: '默认模型', enabled: true, archived: false }],
        },
      },
      conversationModel: { data: null },
      send: vi.fn(),
      busy: false,
    };
    render(<AgentConversation agent={agent as unknown as ReturnType<typeof usePersonalAgent>} />);
    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '输入框里已有草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '编辑重发' }));
    expect(await screen.findByText('当前输入框已有未发送草稿，是否用这条消息覆盖？')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '保留当前草稿' }));
    await waitFor(() => expect(screen.queryByText('恢复到输入框')).not.toBeInTheDocument());
    expect(textbox).toHaveValue('输入框里已有草稿');
    expect(screen.getByText('需要重新编辑的原消息')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '编辑重发' }));
    await screen.findByText('当前输入框已有未发送草稿，是否用这条消息覆盖？');
    fireEvent.click(screen.getByRole('button', { name: '覆盖草稿' }));
    await waitFor(() => expect(textbox).toHaveValue('需要重新编辑的原消息'));
    expect(screen.queryByRole('button', { name: '编辑重发' })).not.toBeInTheDocument();
  } finally {
    if (prevShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', prevShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (prevClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', prevClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});
