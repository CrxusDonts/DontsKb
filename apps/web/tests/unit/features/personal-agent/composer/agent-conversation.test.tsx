import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({ TaskRow: () => null }));
beforeEach(() => localStorage.clear());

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
