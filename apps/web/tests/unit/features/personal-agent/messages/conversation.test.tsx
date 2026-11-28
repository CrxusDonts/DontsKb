import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import {
  removePendingMessage,
  writePendingMessage,
} from '../../../../../src/features/personal-agent/runtime/pending-messages';
import type { WorkRefSummary } from '../../../../../src/features/personal-agent/runtime/task-stream';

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
  expect(log).toHaveClass('pb-16');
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
it('shows only a loading state while the selected conversation is first read', () => {
  render(<AgentConversation agent={{ ...agent, snapshot: null, error: null } as any} />);
  expect(screen.getByRole('status', { name: '正在读取对话' })).toBeVisible();
  expect(screen.queryByText('今天想完成什么？')).not.toBeInTheDocument();
});
it('keeps existing messages on reconnect error and shows the error once', () => {
  const retry = vi.fn();
  render(
    <AgentConversation agent={{ ...agent, snapshot: { tasks: [{ id: 't' }] }, error: '连接暂时中断', retry } as any} />,
  );
  expect(screen.getByText('消息')).toBeVisible();
  expect(screen.getAllByText('连接暂时中断')).toHaveLength(1);
  const button = screen.getByRole('button', { name: /^重试$/ });
  expect(button).toHaveAttribute('data-slot', 'button');
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.getByText('消息')).toBeVisible();
});
it('does not show a loading or empty state after initial read fails', () => {
  render(<AgentConversation agent={{ ...agent, snapshot: null, error: '连接暂时中断', retry: vi.fn() } as any} />);
  expect(screen.getByText('连接暂时中断')).toBeVisible();
  expect(screen.queryByRole('status', { name: '正在读取对话' })).not.toBeInTheDocument();
  expect(screen.queryByText('今天想完成什么？')).not.toBeInTheDocument();
});
it('shows lightweight reconnect feedback while keeping the existing conversation readable', () => {
  render(
    <AgentConversation
      agent={{ ...agent, connected: false, snapshot: { tasks: [{ id: 't' }] }, error: null } as any}
    />,
  );
  const status = screen.getByRole('status', { name: '正在连接对话' });
  expect(status).toBeVisible();
  expect(status).toHaveClass('absolute');
  expect(screen.getByText('消息')).toBeVisible();
  expect(screen.queryByRole('status', { name: '正在读取对话' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^重试$/ })).not.toBeInTheDocument();
});

it('renders calm left-aligned presence spark for optimistic pending submissions while preserving failure controls', () => {
  const scope = JSON.stringify(['http://localhost', 'owner', 'c-pending-only']);
  writePendingMessage(scope, {
    operationId: 'op-pending-spark',
    content: 'PiAgent的整体架构是什么样的',
    status: 'accepted',
    createdAt: '2026-11-28T00:00:01Z',
  });
  try {
    render(
      <AgentConversation
        layout="page"
        agent={
          {
            ...agent,
            conversationId: 'c-pending-only',
            snapshot: {
              conversation: { id: 'c-pending-only', title: '安静等待', sequence: 1, attention: [] },
              tasks: [],
              references: [],
              messages: [],
              sequence: 1,
            },
          } as any
        }
      />,
    );
    expect(screen.getByText('PiAgent的整体架构是什么样的')).toBeVisible();
    expect(screen.queryByText('正在处理…')).not.toBeInTheDocument();
    expect(screen.queryByText('发送中…')).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="agent-presence-spark"]')).toBeInTheDocument();
  } finally {
    removePendingMessage(scope, 'op-pending-spark');
  }
});

it('hides transient pending status copy while preserving unconfirmed and rejected retry controls', () => {
  const scope = JSON.stringify(['http://localhost', 'owner', 'c-pending']);
  writePendingMessage(scope, {
    operationId: 'op-unconfirmed',
    content: '结果未确认的提问',
    status: 'unconfirmed',
    createdAt: '2026-11-28T00:00:01Z',
  });
  writePendingMessage(scope, {
    operationId: 'op-rejected',
    content: '发送被拒的提问',
    status: 'rejected',
    createdAt: '2026-11-28T00:00:02Z',
  });
  writePendingMessage(scope, {
    operationId: 'op-accepted',
    content: '已平滑发出的提问',
    status: 'accepted',
    createdAt: '2026-11-28T00:00:03Z',
  });
  try {
    render(
      <AgentConversation
        layout="page"
        agent={
          {
            ...agent,
            conversationId: 'c-pending',
            snapshot: {
              conversation: { id: 'c-pending', title: '发送恢复', sequence: 1, attention: [] },
              tasks: [],
              references: [],
              messages: [],
              sequence: 1,
            },
          } as any
        }
      />,
    );
    expect(screen.getByText('已平滑发出的提问')).toBeVisible();
    expect(screen.getByText('已发送')).toHaveClass('sr-only');
    expect(document.querySelector('[data-slot="agent-presence-spark"]')).toBeInTheDocument();
    expect(screen.getByText('结果未确认的提问')).toBeVisible();
    expect(screen.getByText('发送结果未确认')).toBeVisible();
    expect(screen.getByRole('button', { name: '核实并重试' })).toBeVisible();
    expect(screen.getByText('发送被拒的提问')).toBeVisible();
    expect(screen.getByText('发送被拒绝，请检查后重新输入')).toBeVisible();
    expect(screen.getByRole('button', { name: '编辑并重发' })).toBeVisible();
  } finally {
    removePendingMessage(scope, 'op-unconfirmed');
    removePendingMessage(scope, 'op-rejected');
    removePendingMessage(scope, 'op-accepted');
  }
});

it('does not use the retired single-model response while the current catalog is loading', () => {
  render(
    <AgentConversation agent={{ ...agent, catalog: { data: undefined, isPending: true, refetch: vi.fn() } } as any} />,
  );
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } });
  expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
});

it('renders standalone status replies without mounting TaskRow or hero empty state', () => {
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '进展查询', sequence: 2, attention: [] },
            tasks: [],
            references: [],
            messages: [
              {
                id: 'msg-u1',
                conversationId: 'c',
                role: 'user',
                kind: 'user_input',
                content: '到哪了',
                action: 'status_query',
                linkedTaskId: null,
                targetTaskId: null,
                targetGoalRevision: null,
                references: [],
                usage: null,
                createdAt: '2026-11-24T00:00:01Z',
              },
              {
                id: 'msg-a1',
                conversationId: 'c',
                role: 'assistant',
                kind: 'status_reply',
                content: '当前已完成 2 份访谈读取，正在整理大纲。',
                action: null,
                linkedTaskId: null,
                targetTaskId: null,
                targetGoalRevision: null,
                references: [],
                usage: null,
                createdAt: '2026-11-24T00:00:02Z',
              },
            ],
            sequence: 2,
          },
        } as any
      }
    />,
  );
  expect(screen.getByText('到哪了')).toBeVisible();
  expect(screen.getByText('当前已完成 2 份访谈读取，正在整理大纲。')).toBeVisible();
  expect(screen.queryByText('今天想完成什么？')).not.toBeInTheDocument();
  expect(screen.queryByText('消息')).not.toBeInTheDocument();
});

it('renders fenced markdown blocks inside standalone assistant messages with wrap enabled and copy support', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '模板提示词', sequence: 2, attention: [] },
            tasks: [],
            references: [],
            messages: [
              {
                id: 'msg-a1',
                conversationId: 'c',
                role: 'assistant',
                kind: 'status_reply',
                content: ['说明如下：', '', '```markdown', '# 角色与任务', '请展开调研分析。', '```'].join('\n'),
                action: null,
                linkedTaskId: null,
                targetTaskId: null,
                targetGoalRevision: null,
                references: [],
                createdAt: '2026-11-24T00:00:02Z',
              },
            ],
            sequence: 2,
          },
        } as any
      }
    />,
  );
  expect(screen.getByText('markdown')).toBeVisible();
  const wrapToggle = screen.getByRole('button', { name: '自动换行' });
  const pre = screen.getByText(/# 角色与任务/).closest('pre')!;
  expect(pre.parentElement).toHaveAttribute('data-block-variant', 'prose');
  expect(pre.parentElement).toHaveClass('bg-kb-surface');
  expect(wrapToggle).toHaveAttribute('aria-pressed', 'true');
  expect(pre).toHaveAttribute('data-wrapped', 'true');
  fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('# 角色与任务\n请展开调研分析。'));
});
