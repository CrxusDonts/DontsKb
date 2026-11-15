import { act, fireEvent, render, screen } from '@testing-library/react';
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
          name: 'apply_document_candidate',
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
it('shows real tool attempts rather than the deduplicated ASK charge', () => {
  const completed = {
    ...task,
    status: 'completed',
    activeMillis: 0,
    toolCalls: 4,
    executionPolicy: { budgetEpoch: 1 },
    executionUsage: { toolCharges: 4, toolAttempts: 5 },
  } as PersonalTask;
  render(<TaskProgress task={completed} hasText />);
  fireEvent.click(screen.getByText('调用了 5 次工具', { selector: 'summary span' }));
  expect(screen.getByText('工具调用 5 次')).toBeVisible();
  expect(screen.queryByText('工具调用 4 次')).not.toBeInTheDocument();
});
it('labels current-round attempts without presenting them as the lifetime total', () => {
  const continued = {
    ...task,
    status: 'completed',
    activeMillis: 0,
    toolCalls: 40,
    executionPolicy: { budgetEpoch: 2 },
    executionUsage: { toolCharges: 2, toolAttempts: 3 },
  } as PersonalTask;
  render(<TaskProgress task={continued} hasText />);
  fireEvent.click(screen.getByText('本次处理调用了 3 次工具', { selector: 'summary span' }));
  expect(screen.getByText('本次处理工具调用 3 次')).toBeVisible();
  expect(screen.queryByText('工具调用 40 次')).not.toBeInTheDocument();
});
it('does not call earlier history empty when a continuation has no new attempts yet', () => {
  const continued = {
    ...task,
    status: 'blocked',
    toolCalls: 40,
    executionPolicy: { budgetEpoch: 2 },
    executionUsage: { toolCharges: 0, toolAttempts: 0 },
  } as PersonalTask;
  render(<TaskProgress task={continued} hasText />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  expect(screen.getByText('详细调用记录暂未同步。')).toBeVisible();
  expect(screen.queryByText('尚无工具调用记录。')).not.toBeInTheDocument();
});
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

const historyItem = {
  id: 'one',
  taskId: 't',
  callId: 'c',
  kind: 'tool' as const,
  name: 'read_document',
  status: 'completed' as const,
  preview: '已有步骤',
  outputPreview: '',
  startedAt: '2026-11-14T00:00:00Z',
  durationMillis: 1,
  revision: 1,
};
it('separates first history failure from empty state and retries with a kit button', async () => {
  let attempts = 0;
  const api = {
    executionItems: async () => {
      if (!attempts++) throw Error();
      return { items: [historyItem] };
    },
    executionItem: async () => {
      throw Error();
    },
  };
  render(<TaskProgress task={{ ...task, status: 'completed' }} hasText={false} api={api} />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒'));
  expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法加载执行步骤');
  expect(screen.queryByText('详细调用记录暂未同步。')).not.toBeInTheDocument();
  const retry = screen.getByRole('button', { name: '重试' });
  expect(retry).toHaveAttribute('data-slot', 'button');
  fireEvent.click(retry);
  expect(await screen.findByText('已有步骤')).toBeVisible();
});
it('keeps loaded history after earlier page fails and retries that page', async () => {
  let failed = false;
  const api = {
    executionItems: async (_id: string, cursor?: string) => {
      if (!cursor) return { items: [historyItem], nextCursor: 'before' };
      if (!failed) {
        failed = true;
        throw Error();
      }
      return { items: [{ ...historyItem, id: 'older', preview: '更早步骤' }] };
    },
    executionItem: async () => {
      throw Error();
    },
  };
  render(<TaskProgress task={task} hasText={false} api={api} />);
  fireEvent.click(screen.getByText('思考中'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更早的步骤' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('其余步骤未能加载');
  expect(screen.getByText('已有步骤')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText('更早步骤')).toBeVisible();
  expect(screen.getByText('已有步骤')).toBeVisible();
});
it('does not append an earlier page after changing tasks', async () => {
  let resolve!: (value: { items: (typeof historyItem)[] }) => void;
  const api = {
    executionItems: async (id: string, cursor?: string) =>
      id === 'other'
        ? { items: [{ ...historyItem, id: 'other', taskId: 'other', preview: '新任务步骤' }] }
        : cursor
          ? new Promise<{ items: (typeof historyItem)[] }>(r => {
              resolve = r;
            })
          : { items: [historyItem], nextCursor: 'before' },
    executionItem: async () => {
      throw Error();
    },
  };
  const view = render(<TaskProgress task={task} hasText={false} api={api} />);
  fireEvent.click(screen.getByText('思考中'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更早的步骤' }));
  view.rerender(<TaskProgress task={{ ...task, id: 'other' }} hasText={false} api={api} />);
  expect(await screen.findByText('新任务步骤')).toBeVisible();
  resolve({ items: [{ ...historyItem, id: 'late', preview: '旧任务迟到步骤' }] });
  await new Promise(r => setTimeout(r, 0));
  expect(screen.queryByText('旧任务迟到步骤')).not.toBeInTheDocument();
});

it('ignores earlier history resolved after the steps are closed', async () => {
  let resolve!: (value: { items: (typeof historyItem)[] }) => void;
  const api = {
    executionItems: async (_id: string, cursor?: string) =>
      cursor
        ? new Promise<{ items: (typeof historyItem)[] }>(r => {
            resolve = r;
          })
        : { items: [historyItem], nextCursor: 'before' },
    executionItem: async () => {
      throw Error();
    },
  };
  render(<TaskProgress task={{ ...task, status: 'completed' }} hasText api={api} />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更早的步骤' }));
  fireEvent.click(screen.getByText('用时 7 分 18 秒'));
  resolve({ items: [{ ...historyItem, id: 'late', preview: '关闭后迟到' }] });
  await new Promise(r => setTimeout(r, 0));
  fireEvent.click(screen.getByText('用时 7 分 18 秒'));
  expect(screen.queryByText('关闭后迟到')).not.toBeInTheDocument();
});

it('does not apply a list response after an active steps panel is closed', async () => {
  const pending: ((value: { items: (typeof historyItem)[] }) => void)[] = [];
  const api = {
    executionItems: async () =>
      new Promise<{ items: (typeof historyItem)[] }>(resolve => {
        pending.push(resolve);
      }),
    executionItem: async () => {
      throw Error();
    },
  };
  const live = {
    ...task,
    activityEvents: [{ eventId: 'live', kind: 'activity', payload: { executionItem: historyItem } }],
  } as unknown as PersonalTask;
  render(<TaskProgress task={live} hasText={false} api={api} />);
  fireEvent.click(screen.getByText('思考中'));
  await new Promise(resolve => setTimeout(resolve, 0));
  for (const resolve of pending) resolve({ items: [{ ...historyItem, id: 'late', preview: '关闭后的列表' }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByText('关闭后的列表')).not.toBeInTheDocument();
});

it.each(['success', 'failure'] as const)(
  'ignores detail %s arriving after the outer steps panel closes',
  async result => {
    let settle!: () => void;
    let calls = 0;
    const api = {
      executionItems: async () => ({ items: [historyItem] }),
      executionItem: async () => {
        calls++;
        if (calls > 1) return new Promise<never>(() => {});
        return new Promise<{
          item: typeof historyItem;
          input: string;
          output: string;
          inputTruncated: boolean;
          outputTruncated: boolean;
        }>((resolve, reject) => {
          settle = () =>
            result === 'success'
              ? resolve({
                  item: historyItem,
                  input: '迟到详情',
                  output: '',
                  inputTruncated: false,
                  outputTruncated: false,
                })
              : reject(Error('late'));
        });
      },
    };
    render(<TaskProgress task={{ ...task, status: 'completed' }} hasText api={api} />);
    fireEvent.click(screen.getByText('用时 7 分 18 秒'));
    fireEvent.click(await screen.findByText('已有步骤'));
    expect(await screen.findByText('正在读取详情…')).toBeVisible();
    fireEvent.click(screen.getByText('用时 7 分 18 秒'));
    settle();
    await new Promise(resolve => setTimeout(resolve, 0));
    fireEvent.click(screen.getByText('用时 7 分 18 秒'));
    expect(screen.queryByText('迟到详情')).not.toBeInTheDocument();
    expect(screen.queryByText('详情暂时无法加载。')).not.toBeInTheDocument();
    expect(await screen.findByText('正在读取详情…')).toBeVisible();
  },
);

it('shows saved message history and loads the next bounded page', async () => {
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => {
      throw Error('unused');
    },
    messagePage: async () => ({ snapshotSequence: 7, items: [{ id: 'm2', text: '第二段历史' }] }),
  };
  const withHistory = {
    ...task,
    status: 'completed',
    messageHistory: { snapshotSequence: 7, items: [{ id: 'm1', text: '第一段历史' }], nextCursor: 'next' },
  } as PersonalTask;
  render(<TaskProgress task={withHistory} hasText api={api} />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  expect(screen.getByText('第一段历史')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '加载更多消息' }));
  expect(await screen.findByText('第二段历史')).toBeVisible();
});

it('ignores an old page after the same task changes goal', async () => {
  let resolvePage!: (page: { snapshotSequence: number; items: { id: string; text: string }[] }) => void;
  const pending = new Promise<{ snapshotSequence: number; items: { id: string; text: string }[] }>(resolve => {
    resolvePage = resolve;
  });
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => {
      throw Error('unused');
    },
    messagePage: async () => pending,
  };
  const oldTask = {
    ...task,
    status: 'completed',
    goalRevision: 1,
    messageHistory: { snapshotSequence: 7, items: [{ id: 'old', text: '旧目标' }], nextCursor: 'old-cursor' },
  } as PersonalTask;
  const view = render(<TaskProgress task={oldTask} hasText api={api} scope="owner" />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  fireEvent.click(screen.getByRole('button', { name: '加载更多消息' }));
  view.rerender(
    <TaskProgress
      task={{
        ...oldTask,
        goalRevision: 2,
        messageHistory: { snapshotSequence: 9, items: [{ id: 'new', text: '新目标' }] },
      }}
      hasText
      api={api}
      scope="owner"
    />,
  );
  await act(async () => resolvePage({ snapshotSequence: 7, items: [{ id: 'late', text: '迟到旧页' }] }));
  expect(screen.getByText('新目标')).toBeVisible();
  expect(screen.queryByText('迟到旧页')).not.toBeInTheDocument();
});

it('keeps loaded messages across a newer snapshot of the same task', async () => {
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => {
      throw Error('unused');
    },
    messagePage: async () => ({ snapshotSequence: 7, items: [{ id: 'm2', text: '已载入旧页' }] }),
  };
  const prior = {
    ...task,
    status: 'completed',
    goalRevision: 1,
    messageHistory: { snapshotSequence: 7, items: [{ id: 'm1', text: '首页' }], nextCursor: 'next' },
  } as PersonalTask;
  const view = render(<TaskProgress task={prior} hasText api={api} scope="owner" />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  fireEvent.click(screen.getByRole('button', { name: '加载更多消息' }));
  expect(await screen.findByText('已载入旧页')).toBeVisible();
  view.rerender(
    <TaskProgress
      task={{
        ...prior,
        messageHistory: { snapshotSequence: 9, items: [{ id: 'm1', text: '首页' }], nextCursor: 'new' },
      }}
      hasText
      api={api}
      scope="owner"
    />,
  );
  expect(await screen.findByText('已载入旧页')).toBeVisible();
});

it('rejects a delayed page from an earlier A scope after A to B to A', async () => {
  let resolvePage!: (page: { snapshotSequence: number; items: { id: string; text: string }[] }) => void;
  const pending = new Promise<{ snapshotSequence: number; items: { id: string; text: string }[] }>(resolve => {
    resolvePage = resolve;
  });
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => {
      throw Error('unused');
    },
    messagePage: async () => pending,
  };
  const pageTask = {
    ...task,
    status: 'completed',
    goalRevision: 1,
    messageHistory: { snapshotSequence: 7, items: [{ id: 'stable', text: '当前页' }], nextCursor: 'next' },
  } as PersonalTask;
  const view = render(<TaskProgress task={pageTask} hasText api={api} scope="A" />);
  fireEvent.click(screen.getByText('用时 7 分 18 秒', { selector: 'summary span' }));
  fireEvent.click(screen.getByRole('button', { name: '加载更多消息' }));
  view.rerender(<TaskProgress task={pageTask} hasText api={api} scope="B" />);
  view.rerender(<TaskProgress task={pageTask} hasText api={api} scope="A" />);
  await act(async () => resolvePage({ snapshotSequence: 7, items: [{ id: 'late', text: '旧 A 迟到页' }] }));
  expect(screen.queryByText('旧 A 迟到页')).not.toBeInTheDocument();
  expect(screen.getByText('当前页')).toBeVisible();
});
