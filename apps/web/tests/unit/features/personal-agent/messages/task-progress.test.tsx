import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TaskProgress } from '../../../../../src/features/personal-agent/messages/task-progress';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

it('refreshes expanded execution history when the same inactive task receives its approval receipt', async () => {
  let applied = false;
  const api = {
    executionItems: async () => ({
      items: [
        {
          id: 'approval',
          taskId: 't',
          callId: 'call',
          kind: 'tool' as const,
          name: 'request_document_approval',
          status: applied ? ('completed' as const) : ('waiting_confirmation' as const),
          preview: '文章',
          outputPreview: applied ? '提案状态：已应用' : '提案状态：等待用户确认',
          startedAt: '2026-11-14T00:00:00Z',
          durationMillis: 0,
          revision: applied ? 4 : 3,
        },
      ],
    }),
    executionItem: async () => {
      throw Error('not opened');
    },
  };
  const pending = {
    ...task,
    status: 'waiting_confirmation',
    proposals: [{ id: 'p', status: 'pending' }],
  } as unknown as PersonalTask;
  const view = render(<TaskProgress task={pending} hasText api={api} />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  expect(await screen.findByText('待确认', { exact: true })).toBeVisible();
  applied = true;
  view.rerender(
    <TaskProgress
      task={{ ...pending, proposals: [{ id: 'p', status: 'applied' }] } as PersonalTask}
      hasText
      api={api}
    />,
  );
  expect(await screen.findByText('已返回', { exact: true })).toBeVisible();
  expect(screen.queryByText('待确认', { exact: true })).not.toBeInTheDocument();
});

const task = {
  id: 't',
  status: 'running',
  currentAction: 'model',
  materials: [],
  toolCalls: 30,
  activeMillis: 438000,
  plan: '',
  activityEvents: [],
} as unknown as PersonalTask;
it('shows tool preparation before dispatch without adding it to executed attempts', () => {
  const preparing = {
    ...task,
    toolCalls: 0,
    currentAction: 'preparing:prepare_document_artifact',
    activityEvents: [
      {
        eventId: 'prepare',
        kind: 'activity',
        payload: { task: { currentAction: 'preparing:prepare_document_artifact' } },
      },
    ],
  } as PersonalTask;
  render(<TaskProgress task={preparing} hasText={false} />);
  const trigger = screen.getByText('正在准备：生成图表作品');
  expect(trigger.closest('summary')).toHaveTextContent('正在准备：生成图表作品');
  fireEvent.click(trigger);
  expect(screen.queryByText(/工具调用.*次/)).not.toBeInTheDocument();
  expect(screen.queryByText('prepare_document_artifact', { exact: true })).not.toBeInTheDocument();
});
it('uses a single animated status and keeps counters out of its trigger', () => {
  render(<TaskProgress task={task} hasText={false} />);
  const trigger = screen.getByText('思考中');
  expect(trigger.closest('details')).not.toHaveAttribute('open');
  expect(trigger.closest('summary')).not.toHaveTextContent('30');
  expect(screen.queryByText('等待模型响应…')).not.toBeInTheDocument();
  expect(screen.getByTestId('agent-activity-indicator')).toHaveClass('motion-safe:animate-spin');
  fireEvent.click(trigger);
  expect(screen.getByText('工具调用 30 次')).toBeVisible();
  expect(screen.queryByText(/0 个来源/)).not.toBeInTheDocument();
});
it('groups consecutive attempts, keeps raw names inside technical details and never invents success', () => {
  const events = ['prepare_document_artifact', 'prepare_document_artifact', 'unmapped_tool'].map(
    (currentAction, sequence) => ({
      eventId: String(sequence),
      kind: 'activity',
      payload: { task: { currentAction } },
    }),
  );
  render(<TaskProgress task={{ ...task, status: 'blocked', activityEvents: events } as PersonalTask} hasText />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  expect(screen.getAllByText('生成图表作品')).toHaveLength(1);
  expect(screen.getByText('× 2')).toBeVisible();
  expect(screen.getByText('工具操作')).toBeVisible();
  expect(screen.getByText('unmapped_tool').closest('details')).not.toHaveAttribute('open');
  expect(screen.queryByText('成功')).not.toBeInTheDocument();
  expect(screen.queryByText(/调用记录不代表执行成功/)).not.toBeInTheDocument();
});
it('stops activity animation when text streams or a task is blocked', () => {
  const view = render(<TaskProgress task={task} hasText />);
  expect(screen.queryByTestId('agent-activity-indicator')).not.toBeInTheDocument();
  view.rerender(<TaskProgress task={{ ...task, status: 'blocked' }} hasText={false} />);
  expect(screen.queryByTestId('agent-activity-indicator')).not.toBeInTheDocument();
});
it('keeps process records quiet and omits internal implementation explanations', () => {
  const activityEvents = [{ eventId: '1', kind: 'activity', payload: { task: { currentAction: 'search_knowledge' } } }];
  render(<TaskProgress task={{ ...task, status: 'completed', activityEvents } as PersonalTask} hasText />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  expect(screen.queryByText(/调用记录不代表执行成功/)).not.toBeInTheDocument();
  expect(screen.queryByText('已调用', { exact: true })).not.toBeInTheDocument();
});

it('uses elapsed time as the collapsed summary instead of a log heading', () => {
  render(<TaskProgress task={{ ...task, status: 'completed' }} hasText />);
  const trigger = screen.getByText('用时 7 分 18 秒', { selector: 'summary span' });
  expect(trigger.closest('details')).not.toHaveAttribute('open');
  expect(screen.queryByText('处理记录')).not.toBeInTheDocument();
  expect(trigger.closest('summary')).not.toHaveTextContent('工具');
});

it('keeps narration and separate tool attempts in order with real error summaries', () => {
  const items = [
    {
      id: 'm1',
      taskId: 't',
      kind: 'message',
      name: 'assistant',
      status: 'completed',
      preview: '先读取资料，再生成文章。',
      outputPreview: '',
      revision: 1,
    },
    {
      id: 'tool1',
      taskId: 't',
      callId: 'call1',
      kind: 'tool',
      name: 'prepare_document_create',
      status: 'needs_correction',
      preview: 'MySQL 架构',
      outputPreview: '表格缺少列定义',
      errorCode: 'needs_correction',
      revision: 2,
    },
    {
      id: 'tool2',
      taskId: 't',
      callId: 'call2',
      kind: 'tool',
      name: 'prepare_document_create',
      status: 'running',
      preview: '修正表格列定义',
      outputPreview: '',
      revision: 1,
    },
  ];
  const activityEvents = items.map((executionItem, i) => ({
    eventId: String(i),
    sequence: i + 1,
    kind: 'activity',
    payload: { executionItem },
  }));
  render(<TaskProgress task={{ ...task, activityEvents } as unknown as PersonalTask} hasText={false} />);
  expect(screen.getByText('先读取资料，再生成文章。')).toBeVisible();
  expect(screen.getAllByText('生成文章候选')).toHaveLength(2);
  expect(screen.getByText('需修正')).toBeVisible();
  expect(screen.getByText('表格缺少列定义')).toBeVisible();
});

it('restores chronological order when the newest-first page has equal timestamps', async () => {
  const base = {
    taskId: 't',
    callId: 'call',
    durationMillis: 1,
    startedAt: '2026-11-14T00:00:00Z',
    revision: 2,
    outputPreview: '',
  };
  const narration = {
    ...base,
    id: 'n',
    kind: 'message' as const,
    name: 'assistant',
    status: 'completed' as const,
    preview: '前置说明',
  };
  const tool = {
    ...base,
    id: 'tool',
    kind: 'tool' as const,
    name: 'prepare_document_create',
    status: 'completed' as const,
    preview: '文章目标',
  };
  render(
    <TaskProgress
      task={task}
      hasText={false}
      api={{
        executionItems: async () => ({ items: [tool, narration] }),
        executionItem: async () => {
          throw new Error('not opened');
        },
      }}
    />,
  );
  await screen.findByText('前置说明');
  const text = screen.getByRole('group', { name: '执行步骤' }).textContent!;
  expect(text.indexOf('前置说明')).toBeLessThan(text.indexOf('生成文章候选'));
});
