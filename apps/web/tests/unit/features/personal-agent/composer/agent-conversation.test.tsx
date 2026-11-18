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

it('keeps the selection source while waiting for a new conversation across page navigation', async () => {
  let finish!: (id: string) => void;
  const create = vi.fn(
    () =>
      new Promise<string>(resolve => {
        finish = resolve;
      }),
  );
  const agent = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    models: { data: [{ available: true, name: '绑定模型' }] },
    create,
    send: vi.fn(),
    busy: false,
  };
  const selection = { id: 'selection', text: '来自文章 A 的选区', from: 1, to: 8 };
  const props = { agent: agent as unknown as ReturnType<typeof usePersonalAgent>, selection };
  const view = render(
    <AgentConversation {...props} selection={undefined} currentDocument={{ id: 'A', title: '文章 A', revision: 1 }} />,
  );
  view.rerender(<AgentConversation {...props} currentDocument={{ id: 'A', title: '文章 A', revision: 1 }} />);
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  view.rerender(<AgentConversation {...props} currentDocument={{ id: 'B', title: '文章 B', revision: 1 }} />);
  await act(async () => finish('created'));
  view.rerender(
    <AgentConversation
      {...props}
      agent={
        { ...agent, conversationId: 'created', snapshot: { tasks: [] } } as unknown as ReturnType<
          typeof usePersonalAgent
        >
      }
      currentDocument={{ id: 'B', title: '文章 B', revision: 1 }}
    />,
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(screen.getByRole('button', { name: '移除上下文 文章 A' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '移除上下文 文章 B' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('starts a card-specific organization task after creating the conversation and attaches its actual identity', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const create = vi.fn().mockResolvedValue('card-conversation');
  const base = {
    owner: 'owner',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: null,
    snapshot: null,
    catalog: { data: { revision: 1, items: [{ id: 'model', name: '已配置模型', enabled: true, archived: false }] } },
    conversationModel: { data: null },
    create,
    send,
    busy: false,
  };
  const currentCapture = { id: 'actual-card', title: '当前资料', revision: 7 };
  const view = render(
    <AgentConversation
      agent={base as unknown as ReturnType<typeof usePersonalAgent>}
      currentCapture={currentCapture}
    />,
  );
  expect(screen.getByRole('heading', { name: '整理这张卡片' })).toBeVisible();
  expect(screen.queryByText('今天想完成什么？')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '开始整理' }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  view.rerender(
    <AgentConversation
      agent={
        {
          ...base,
          conversationId: 'card-conversation',
          snapshot: { conversation: { id: 'card-conversation' }, tasks: [] },
        } as unknown as ReturnType<typeof usePersonalAgent>
      }
      currentCapture={currentCapture}
    />,
  );
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[2]).toMatchObject({
    workflow: { type: 'organize_capture', captureId: 'actual-card', captureRevision: 7, sourceMode: 'auto' },
  });
  expect(send.mock.calls[0]?.[2]?.captures).toBeUndefined();
});
