import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import {
  removePendingMessage,
  writePendingMessage,
} from '../../../../../src/features/personal-agent/runtime/pending-messages';

const renderDiagram = vi.hoisted(() => vi.fn());
vi.mock('@dontskb/editor/browser/mermaid-renderer', () => ({
  renderMermaid: renderDiagram,
}));
vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/messages/task-row', () => ({ TaskRow: () => <p>消息</p> }));

beforeEach(() => {
  renderDiagram
    .mockReset()
    .mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>diagram</text></svg>');
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:mermaid-standalone'),
      revokeObjectURL: vi.fn(),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});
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
  fireEvent.click(screen.getByRole('button', { name: '整理收集箱' }));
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
  expect(log.nextElementSibling).toContainElement(button);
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
  expect(screen.queryByText('新对话')).not.toBeInTheDocument();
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
  expect(screen.queryByText('新对话')).not.toBeInTheDocument();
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

it('renders the shared response spinner for optimistic pending submissions while preserving failure controls', () => {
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
            fork: vi.fn(),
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
    expect(screen.queryByRole('button', { name: '消息操作' })).not.toBeInTheDocument();
    expect(screen.queryByText('正在处理…')).not.toBeInTheDocument();
    expect(screen.queryByText('发送中…')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Agent 正在响应' })).toBeInTheDocument();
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
    expect(screen.getByRole('status', { name: 'Agent 正在响应' })).toBeInTheDocument();
    expect(screen.getByText('结果未确认的提问')).toBeVisible();
    expect(screen.getByText('发送未确认 · 未能确认是否送达')).toBeVisible();
    expect(screen.getByRole('button', { name: '重试' })).toBeVisible();
    expect(screen.getByRole('button', { name: '编辑' })).toBeVisible();
    expect(screen.getByText('发送被拒的提问')).toBeVisible();
    expect(screen.getByText('发送失败 · 服务器未受理此次发送')).toBeVisible();
    expect(screen.getByRole('button', { name: '编辑重发' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: '删除' })).toHaveLength(2);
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
  expect(screen.queryByText('新对话')).not.toBeInTheDocument();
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
  expect(pre.parentElement).toHaveAttribute('data-slot', 'code-block');
  expect(wrapToggle).toHaveAttribute('aria-pressed', 'true');
  expect(pre).toHaveAttribute('data-wrapped', 'true');
  fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('# 角色与任务\n请展开调研分析。'));
});

it('renders Mermaid, callout alerts, and table cards inside standalone assistant messages', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '富内容消息', sequence: 2, attention: [] },
            tasks: [],
            references: [],
            messages: [
              {
                id: 'msg-rich',
                conversationId: 'c',
                role: 'assistant',
                kind: 'status_reply',
                content: [
                  '> [!TIP] 推荐先核对核心指标。',
                  '',
                  '| 阶段 | 耗时 |',
                  '| --- | --- |',
                  '| 检索 | 120ms |',
                  '',
                  '```mermaid',
                  'flowchart LR',
                  '  A --> B',
                  '```',
                ].join('\n'),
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

  const answer = screen.getByLabelText('Agent 回答');
  const callout = answer.querySelector('aside[data-callout-kind="tip"]') as HTMLElement;
  expect(callout).toBeInTheDocument();
  expect(callout).toHaveTextContent('推荐先核对核心指标。');

  const tableCard = answer.querySelector('[data-slot="markdown-table-card"]') as HTMLElement;
  expect(tableCard).toBeInTheDocument();
  fireEvent.click(within(tableCard).getByRole('button', { name: '复制表格' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('阶段\t耗时\n检索\t120ms'));

  expect(await within(answer).findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
});

it('renders all four dontskb-* rich blocks inside standalone assistant messages', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const chartJson = JSON.stringify({
    type: 'line',
    title: '周活跃趋势',
    data: [
      { label: '周一', value: 40 },
      { label: '周二', value: 65 },
    ],
  });
  const metricsJson = JSON.stringify({
    title: '质量概览',
    items: [{ label: '完成率', value: '98%' }],
  });
  const timelineJson = JSON.stringify({
    title: '发布节奏',
    items: [{ time: 'Day 1', title: '内测开启', status: 'done' }],
  });
  const tabsJson = JSON.stringify({
    title: '视角切换',
    tabs: [
      { label: '研发', body: '接口已稳定' },
      { label: '产品', body: '交互已验证' },
    ],
  });

  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '富块独立消息', sequence: 2, attention: [] },
            tasks: [],
            references: [],
            messages: [
              {
                id: 'msg-rich-blocks',
                conversationId: 'c',
                role: 'assistant',
                kind: 'status_reply',
                content: [
                  '```dontskb-chart',
                  chartJson,
                  '```',
                  '',
                  '```dontskb-metrics',
                  metricsJson,
                  '```',
                  '',
                  '```dontskb-timeline',
                  timelineJson,
                  '```',
                  '',
                  '```dontskb-tabs',
                  tabsJson,
                  '```',
                ].join('\n'),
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

  const answer = screen.getByLabelText('Agent 回答');
  expect(answer.querySelector('[data-block-variant="dontskb-chart"]')).toHaveTextContent('周活跃趋势');
  expect(answer.querySelector('[data-block-variant="dontskb-metrics"]')).toHaveTextContent('98%');
  expect(answer.querySelector('[data-block-variant="dontskb-timeline"]')).toHaveTextContent('内测开启');
  const tabsCard = answer.querySelector('[data-block-variant="dontskb-tabs"]') as HTMLElement;
  expect(tabsCard).toHaveTextContent('接口已稳定');
  await user.click(within(tabsCard).getByRole('tab', { name: '产品' }));
  expect(tabsCard).toHaveTextContent('交互已验证');

  fireEvent.click(within(tabsCard).getByRole('radio', { name: '源码' }));
  expect(tabsCard.querySelector('pre')).toHaveTextContent(tabsJson);
  fireEvent.click(within(tabsCard).getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(tabsJson));
});

it('preserves the inherited prefix order ahead of new turns and forks an inherited answer by its own ID', async () => {
  const fork = vi.fn().mockResolvedValue(undefined);
  const message = (id: string, role: string, kind: string, createdAt: string) => ({
    id,
    role,
    kind,
    content: id,
    createdAt,
    conversationId: 'c',
    references: [],
  });
  const messages = [
    message('先前提问', 'user', 'fork_history', '2026-12-01T01:00:00Z'),
    message('检查更新', 'system', 'fork_history', '2026-12-01T00:02:00Z'),
    message('先前答复', 'assistant', 'fork_history', '2026-12-01T00:00:00Z'),
    message('继续提问', 'user', 'user_input', '2026-12-01T00:05:00Z'),
  ];
  render(<AgentConversation agent={{ ...agent, fork, snapshot: { tasks: [], messages } } as any} />);
  const rows = within(screen.getByRole('log')).getAllByRole('article');
  expect(rows.map(row => row.dataset.standaloneMessage)).toEqual(['先前提问', '检查更新', '先前答复', '继续提问']);
  const inheritedRun = rows[1]!;
  expect(inheritedRun).toHaveAttribute('data-from', 'system');
  expect(inheritedRun).toHaveTextContent('定时任务已触发');
  expect(within(inheritedRun).queryByRole('link')).toBeNull();
  expect(within(inheritedRun).queryByRole('button', { name: '查看本次运行' })).toBeNull();
  const user = userEvent.setup();
  await user.click(within(rows[1]!).getByRole('button', { name: '消息操作' }));
  await user.click(screen.getByRole('menuitem', { name: '从这里另开对话' }));
  expect(fork).toHaveBeenCalledWith({ kind: 'message', id: '检查更新' });
  await user.click(within(rows[2]!).getByRole('button', { name: '消息操作' }));
  await user.click(screen.getByRole('menuitem', { name: '从这里另开对话' }));
  expect(fork).toHaveBeenCalledWith({ kind: 'message', id: '先前答复' });
});

it('renders system/compaction_summary as a collapsible timeline divider in chronological order with optional focus', async () => {
  const user = userEvent.setup();
  render(
    <AgentConversation
      layout="page"
      agent={
        {
          ...agent,
          snapshot: {
            conversation: { id: 'c', title: '压缩时间线', sequence: 4, attention: [] },
            tasks: [
              {
                id: 'task-before',
                conversationId: 'c',
                goal: '第一轮任务',
                goalRevision: 1,
                status: 'completed',
                createdAt: '2026-12-04T10:00:00Z',
                updatedAt: '2026-12-04T10:01:00Z',
              },
              {
                id: 'task-after',
                conversationId: 'c',
                goal: '压缩后的新任务',
                goalRevision: 1,
                status: 'completed',
                createdAt: '2026-12-04T10:05:00Z',
                updatedAt: '2026-12-04T10:06:00Z',
              },
            ],
            references: [],
            messages: [
              {
                id: 'msg-comp-1',
                conversationId: 'c',
                role: 'system',
                kind: 'compaction_summary',
                content: '### 核心结论\n\n- 已锁定 OpenAPI 路径\n- 下一步实现前端分割条',
                references: [],
                compactionMeta: {
                  compactedTurns: 3,
                  sourceChars: 9600,
                  summaryChars: 420,
                  instruction: '保留接口与架构决策',
                },
                createdAt: '2026-12-04T10:02:00Z',
              },
            ],
            sequence: 4,
          },
        } as any
      }
    />,
  );

  // Must NOT be rendered as a scheduled-task system banner or user bubble
  expect(screen.queryByText('定时任务已触发')).not.toBeInTheDocument();

  const log = screen.getByRole('log');
  const divider = within(log).getByRole('region', { name: '上下文压缩摘要' });
  expect(divider).toHaveAttribute('data-standalone-message', 'msg-comp-1');
  expect(divider).toHaveAttribute('data-message-kind', 'compaction_summary');

  // Verify chronological ordering: TaskRow(before) -> CompactionSummaryDivider -> TaskRow(after)
  const contentChildren = Array.from(divider.parentElement!.children);
  expect(contentChildren.indexOf(divider)).toBe(1);

  const trigger = within(divider).getByRole('button', { name: /已压缩较早上下文（涵盖 3 轮）/ });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveTextContent('查看摘要');
  expect(screen.queryByText('保留接口与架构决策')).not.toBeInTheDocument();

  await user.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(trigger).toHaveTextContent('收起摘要');
  expect(within(divider).getByText('保留重点：')).toBeVisible();
  expect(within(divider).getByText('保留接口与架构决策')).toBeVisible();
  expect(within(divider).getByRole('heading', { name: '核心结论' })).toBeVisible();
  expect(within(divider).getByText('已锁定 OpenAPI 路径')).toBeVisible();

  await user.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
