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

it('renders calm left-aligned presence spark instead of noisy status text for queued or pending turns, while preserving failure controls', () => {
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '安静等待', sequence: 1, attention: [] },
            tasks: [],
            references: [],
            messages: [
              {
                id: 'msg-u-queued',
                conversationId: 'c',
                role: 'user',
                kind: 'user_input',
                content: 'PiAgent的整体架构是什么样的',
                action: null,
                linkedTaskId: null,
                targetTaskId: null,
                targetGoalRevision: null,
                references: [],
                usage: null,
                turnStatus: 'queued',
                createdAt: '2026-11-28T00:00:01Z',
              },
            ],
            sequence: 1,
          },
        } as any
      }
    />,
  );
  expect(screen.getByText('PiAgent的整体架构是什么样的')).toBeVisible();
  expect(screen.queryByText('正在处理…')).not.toBeInTheDocument();
  expect(screen.queryByText('发送中…')).not.toBeInTheDocument();
  expect(screen.queryByText('已发送')).not.toBeInTheDocument();
  expect(document.querySelector('[data-slot="agent-presence-spark"]')).toBeInTheDocument();
});

it('uses quiet clock tooltip when another task is actively running ahead of a queued user turn', () => {
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '排队中', sequence: 2, attention: [] },
            tasks: [
              {
                id: 'task-running',
                goal: '先跑这个任务',
                status: 'running',
                createdAt: '2026-11-28T00:00:00Z',
              },
            ],
            references: [],
            messages: [
              {
                id: 'msg-u-behind',
                conversationId: 'c',
                role: 'user',
                kind: 'user_input',
                content: '稍后再回答这句',
                action: null,
                linkedTaskId: null,
                targetTaskId: null,
                targetGoalRevision: null,
                references: [],
                usage: null,
                turnStatus: 'queued',
                createdAt: '2026-11-28T00:00:02Z',
              },
            ],
            sequence: 2,
          },
        } as any
      }
    />,
  );
  expect(screen.getByText('稍后再回答这句')).toBeVisible();
  expect(screen.queryByText('正在处理…')).not.toBeInTheDocument();
  expect(document.querySelector('[title="等待当前任务完成后继续"]')).toBeInTheDocument();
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

it('shows each historical article and file version and sends the selected reference unchanged', async () => {
  const references: WorkRefSummary[] = [
    { ref: { refType: 'document', documentId: 'doc', revision: 1 }, title: '文章初稿', goalRevision: 0 },
    {
      ref: { refType: 'document', documentId: 'doc', revision: 2 },
      title: '文章修订稿',
      versionLabel: 'r2',
      goalRevision: 0,
    },
    {
      ref: { refType: 'output', sourceTaskId: 't', outputId: 'report', version: 1, sha256: 'a'.repeat(64) },
      title: '旧报告.md',
      versionLabel: 'v1',
      goalRevision: 1,
    },
    {
      ref: { refType: 'output', sourceTaskId: 't', outputId: 'report', version: 2, sha256: 'b'.repeat(64) },
      title: '新报告.md',
      versionLabel: 'v2',
      goalRevision: 1,
    },
  ];
  const send = vi.fn().mockResolvedValue(true);
  render(
    <AgentConversation
      agent={
        {
          ...agent,
          owner: 'versioned-reference-owner',
          send,
          catalog: {
            data: { defaultProfileId: 'm', items: [{ id: 'm', name: '模型', enabled: true, archived: false }] },
          },
          conversationModel: { data: null },
          snapshot: {
            tasks: [],
            references,
            messages: [
              {
                id: 'clarification',
                conversationId: 'c',
                role: 'assistant',
                kind: 'clarification',
                content: '你想修改哪个版本？',
                references: references.map(summary => summary.ref),
                createdAt: '2026-11-24T00:00:00Z',
              },
            ],
          },
        } as any
      }
    />,
  );

  expect(screen.getByRole('button', { name: '修改《文章修订稿》r2' })).toBeVisible();
  expect(screen.getByRole('button', { name: '修改《新报告.md》v2' })).toBeVisible();
  for (const [index, name] of [
    [0, '修改《文章初稿》r1'],
    [2, '修改《旧报告.md》v1'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '补充第二段' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith(
        expect.any(String),
        '补充第二段',
        expect.objectContaining({ targetRef: references[index]?.ref }),
      ),
    );
  }
});
