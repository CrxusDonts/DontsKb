import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({ TaskRow: () => <p>消息</p> }));
const agent = {
  owner: 'owner',
  origin: 'http://localhost',
  conversationId: 'c',
  snapshot: { tasks: [] },
  models: { data: [{ available: true, name: '模型' }] },
  busy: false,
  create: vi.fn(),
  send: vi.fn(),
};
it('fills a suggestion into the composer without sending', async () => {
  render(<AgentConversation agent={agent as any} />);
  fireEvent.click(screen.getByRole('button', { name: '帮我整理收集箱里的卡片' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('帮我整理收集箱里的卡片'));
  expect(agent.send).not.toHaveBeenCalled();
});
it('shows return-to-latest after scrolling up, keeps the position on updates and resumes following on click', () => {
  const state = { ...agent, snapshot: { tasks: [{ id: 't' }] } };
  const view = render(<AgentConversation agent={state as any} />);
  const log = screen.getByRole('log');
  Object.defineProperties(log, {
    scrollHeight: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 200 },
  });
  log.scrollTop = 100;
  fireEvent.scroll(log);
  const button = screen.getByRole('button', { name: '回到最新' });
  view.rerender(<AgentConversation agent={{ ...state, snapshot: { tasks: [{ id: 't' }] } } as any} />);
  expect(log.scrollTop).toBe(100);
  const scrollTo = vi.fn();
  log.scrollTo = scrollTo;
  fireEvent.click(button);
  expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' });
  log.scrollTop = 400;
  fireEvent.scroll(log);
  expect(screen.queryByRole('button', { name: '回到最新' })).not.toBeInTheDocument();
  view.rerender(<AgentConversation agent={{ ...state, snapshot: { tasks: [{ id: 't' }] } } as any} />);
  expect(log.scrollTop).toBe(1000);
});
