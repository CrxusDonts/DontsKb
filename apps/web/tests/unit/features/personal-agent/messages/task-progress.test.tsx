import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  deriveTaskProgressHeader,
  findCompletedAutoCompactions,
  isTaskAutoCompacting,
  TaskProgress,
  TOOL_DISPLAY_LABELS,
  toolDisplayLabel,
} from '../../../../../src/features/personal-agent/messages/task-progress';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

function getTrigger(text: string) {
  const el = screen.getByText(text, { selector: '[data-slot="chain-of-thought-trigger"] span' });
  return el.closest('[data-slot="chain-of-thought-trigger"]') as HTMLButtonElement;
}

function recordRow(id: string) {
  return document.querySelector<HTMLElement>(`[data-execution-record="${id}"]`);
}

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
          name: 'write_doc',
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
  expect(getTrigger('等待你确认操作')).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(getTrigger('等待你确认操作'));
  const call = await screen.findByRole('button', { name: /写入文章/ });
  expect(call).toHaveAccessibleDescription('写入文章 · 待确认');
  applied = true;
  view.rerender(
    <TaskProgress
      task={{ ...pending, proposals: [{ id: 'p', status: 'applied' }] } as PersonalTask}
      hasText
      api={api}
    />,
  );
  await waitFor(() => expect(call).toHaveAccessibleDescription('写入文章 · 已返回'));
  expect(screen.queryByText('待确认', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByText('已返回', { exact: true })).not.toBeInTheDocument();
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

it('keeps counts out of the completion heading', () => {
  const completed = {
    ...task,
    status: 'completed',
    activeMillis: 0,
    toolCalls: 4,
    executionPolicy: { budgetEpoch: 1 },
    executionUsage: { toolCharges: 4, toolAttempts: 5 },
  } as PersonalTask;
  const { container } = render(<TaskProgress task={completed} hasText />);
  const trigger = getTrigger('处理完成');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(container.querySelector('details')).toBeNull();
  expect(screen.queryByText('工具调用 5 次')).not.toBeInTheDocument();
  expect(screen.queryByText('工具调用 4 次')).not.toBeInTheDocument();
});

it('does not present current-round attempts in the task completion heading', () => {
  const continued = {
    ...task,
    status: 'completed',
    toolCalls: 40,
    executionPolicy: { budgetEpoch: 2 },
    executionUsage: { toolCharges: 2, toolAttempts: 3 },
  } as PersonalTask;
  render(<TaskProgress task={continued} hasText />);
  const trigger = getTrigger('处理完成 · 7 分 18 秒');
  expect(trigger).toBeVisible();
  fireEvent.click(trigger);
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
  expect(screen.getByText('详细调用记录暂未同步。')).toBeVisible();
  expect(screen.queryByText('尚无工具调用记录。')).not.toBeInTheDocument();
});

it('shows tool preparation before dispatch without adding it to executed attempts', () => {
  const preparing = {
    ...task,
    toolCalls: 0,
    currentAction: 'preparing:render_diagram',
    activityEvents: [
      {
        eventId: 'prepare',
        kind: 'activity',
        payload: { task: { currentAction: 'preparing:render_diagram' } },
      },
    ],
  } as PersonalTask;
  render(<TaskProgress task={preparing} hasText={false} />);
  expect(screen.getByText('正在准备：渲染图表')).toBeVisible();
  expect(screen.queryByText('尚无工具调用记录。')).not.toBeInTheDocument();
  expect(screen.queryByText(/工具调用.*次/)).not.toBeInTheDocument();
  expect(screen.queryByText('render_diagram', { exact: true })).not.toBeInTheDocument();
});

it('stays calm single-line shimmer during idle thinking without empty panel or duplicate footer buttons', () => {
  render(<TaskProgress task={task} hasText={false} onOpenWorkspaceTrace={vi.fn()} />);
  expect(screen.getByText('思考中')).toBeVisible();
  expect(screen.getByText('思考中').closest('[role="status"]')).toBeInTheDocument();
  expect(screen.queryByText('尚无工具调用记录。')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '查看完整记录' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '查看轨迹瀑布图' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '过程与耗时' })).not.toBeInTheDocument();
  const indicator = screen.getByTestId('agent-activity-indicator');
  expect(indicator).toHaveAttribute('aria-hidden', 'true');
  expect(screen.queryByText(/0 个来源/)).not.toBeInTheDocument();
});

it('shows readable step preview and unified footer only once settled', async () => {
  const onOpenTrace = vi.fn();
  const readItem = {
    id: 'cap-1',
    taskId: 't',
    callId: 'c-cap',
    kind: 'tool' as const,
    name: 'read_doc',
    status: 'completed' as const,
    preview: '架构演进笔记',
    outputPreview: '',
    startedAt: '2026-11-14T00:00:00Z',
    durationMillis: 300,
    revision: 1,
  };
  const api = {
    executionItems: async () => ({ items: [readItem] }),
    executionItem: async () => {
      throw Error('unused');
    },
  };
  const view = render(<TaskProgress task={task} hasText={false} api={api} onOpenWorkspaceTrace={onOpenTrace} />);
  expect(await screen.findByText('架构演进笔记')).toBeVisible();
  // No footer button clutter while actively running
  expect(screen.queryByRole('button', { name: '过程与耗时' })).not.toBeInTheDocument();

  view.rerender(
    <TaskProgress
      task={
        { ...task, status: 'completed', activeMillis: 6200, executionUsage: { outputTokensUsed: 1840 } } as PersonalTask
      }
      hasText
      api={api}
      onOpenWorkspaceTrace={onOpenTrace}
    />,
  );
  fireEvent.click(getTrigger('处理完成 · 6 秒'));
  expect(screen.getByText('1,840 tokens · 6 秒')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '过程与耗时' }));
  expect(onOpenTrace).toHaveBeenCalledOnce();
});

it('stops the activity spinner when text streams or a task is blocked', () => {
  const view = render(<TaskProgress task={task} hasText />);
  expect(screen.queryByTestId('agent-activity-indicator')).not.toBeInTheDocument();
  expect(screen.getByText('正在回复')).not.toHaveAttribute('data-slot', 'text-shimmer');
  view.rerender(<TaskProgress task={{ ...task, status: 'blocked' }} hasText={false} />);
  expect(screen.queryByTestId('agent-activity-indicator')).not.toBeInTheDocument();
});

it('keeps process records quiet and omits internal implementation explanations', () => {
  const activityEvents = [{ eventId: '1', kind: 'activity', payload: { task: { currentAction: 'search' } } }];
  render(<TaskProgress task={{ ...task, status: 'completed', activityEvents } as PersonalTask} hasText />);
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  expect(screen.queryByText(/调用记录不代表执行成功/)).not.toBeInTheDocument();
  expect(screen.queryByText('已调用', { exact: true })).not.toBeInTheDocument();
});

it('uses elapsed time as the collapsed summary instead of a log heading', () => {
  render(<TaskProgress task={{ ...task, status: 'completed' }} hasText />);
  const trigger = getTrigger('处理完成 · 7 分 18 秒');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('处理记录')).not.toBeInTheDocument();
  expect(trigger).not.toHaveTextContent('工具');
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
      name: 'write_doc',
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
      name: 'write_doc',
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
  const currentAction = getTrigger('写入文章');
  expect(currentAction).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('先读取资料，再生成文章。')).toBeVisible();
  expect(
    within(screen.getByRole('list', { name: '执行时间线' })).getAllByRole('button', { name: /写入文章/ }),
  ).toHaveLength(2);
  expect(recordRow('tool1')).toHaveTextContent('需修正');
  expect(recordRow('tool1')).toHaveTextContent('表格缺少列定义');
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
    name: 'write_doc',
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
  const text = screen.getByRole('list', { name: '执行时间线' }).textContent!;
  expect(text.indexOf('前置说明')).toBeLessThan(text.indexOf('写入文章'));
});

const historyItem = {
  id: 'one',
  taskId: 't',
  callId: 'c',
  kind: 'tool' as const,
  name: 'read_doc',
  status: 'completed' as const,
  preview: '已有步骤',
  outputPreview: '',
  startedAt: '2026-11-14T00:00:00Z',
  durationMillis: 1,
  revision: 1,
};

it('folds an output-limit pause and keeps late history out of the conversation', async () => {
  const paused: PersonalTask = { ...task, status: 'blocked', blocker: 'model_output_limit', canResume: true };
  let finish!: (value: { items: (typeof historyItem)[] }) => void;
  const pending = new Promise<{ items: (typeof historyItem)[] }>(resolve => {
    finish = resolve;
  });
  const api = { executionItems: vi.fn(() => pending), executionItem: vi.fn() };
  const view = render(<TaskProgress task={task} hasText api={api} />);
  expect(api.executionItems).toHaveBeenCalledTimes(1);
  view.rerender(<TaskProgress task={paused} hasText api={api} />);
  const trigger = () =>
    screen.getByRole('group', { name: '执行步骤' }).querySelector('[data-slot="chain-of-thought-trigger"]')!;
  expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  await act(async () => finish({ items: [historyItem] }));
  expect(screen.queryByRole('button', { name: /读取文章/ })).not.toBeInTheDocument();
  expect(api.executionItems).toHaveBeenCalledTimes(1);

  view.unmount();
  const history = render(<TaskProgress task={paused} hasText api={api} />);
  expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  expect(api.executionItems).toHaveBeenCalledTimes(1);
  fireEvent.click(trigger());
  expect(await screen.findByRole('button', { name: /读取文章/ })).toBeVisible();
  history.rerender(<TaskProgress task={task} hasText api={api} />);
  history.rerender(<TaskProgress task={paused} hasText api={api} />);
  expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(trigger());
  history.rerender(<TaskProgress task={task} hasText api={api} />);
  expect(trigger()).toHaveAttribute('aria-expanded', 'false');
});

it('opens each recorded call in the conversation and reveals a live failure on its own step', async () => {
  const first = { ...historyItem, id: 'first', preview: '第一篇文章', durationMillis: 0 };
  const second = { ...historyItem, id: 'second', callId: 'c2', preview: '第二篇文章', status: 'running' as const };
  const executionItem = vi.fn(async (_taskId: string, id: string) => ({
    item: id === first.id ? first : second,
    input: id === first.id ? '第一篇的输入' : '第二篇的输入',
    output: id === first.id ? '第一篇的公开返回' : '第二篇的真实错误',
    inputTruncated: false,
    outputTruncated: false,
  }));
  const api = { executionItems: async () => ({ items: [second, first] }), executionItem };
  const view = render(<TaskProgress task={task} hasText={false} api={api} />);
  const timeline = await screen.findByRole('list', { name: '执行时间线' });
  const [firstRow, secondRow] = within(timeline).getAllByRole('listitem');
  expect(firstRow).toHaveAttribute('data-slot', 'chain-of-thought-step');
  expect(firstRow).toHaveAttribute('data-execution-record', 'first');
  expect(secondRow?.querySelector('[data-slot="execution-step"]')).toHaveAttribute('data-status', 'running');
  expect(firstRow).toHaveTextContent('第一篇文章');
  expect(secondRow).toHaveTextContent('第二篇文章');
  expect(executionItem).not.toHaveBeenCalled();
  fireEvent.click(within(firstRow!).getByRole('button', { name: /读取文章/ }));
  expect(await within(firstRow!).findByText('第一篇的公开返回')).toBeVisible();
  expect(within(firstRow!).getByRole('heading', { name: '参数' })).toBeVisible();
  expect(within(firstRow!).getByRole('heading', { name: '结果' })).toBeVisible();
  expect(within(secondRow!).getByRole('button', { name: /读取文章/ })).toHaveAttribute('aria-expanded', 'false');
  const failed = { ...second, status: 'failed', revision: 2, outputPreview: '读取第二篇失败' };
  view.rerender(
    <TaskProgress
      task={
        {
          ...task,
          activityEvents: [{ eventId: 'error', kind: 'activity', payload: { executionItem: failed } }],
        } as PersonalTask
      }
      hasText={false}
      api={api}
    />,
  );
  expect(await within(secondRow!).findByText('第二篇的真实错误')).toBeVisible();
  expect(within(secondRow!).getByRole('button', { name: /读取文章/ })).toHaveAttribute('aria-expanded', 'true');
  expect(within(firstRow!).getByText('第一篇的公开返回')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('[data-slot="reasoning"]')).toBeNull();
});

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
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  expect(await screen.findByRole('alert')).toHaveTextContent('读取执行记录失败');
  expect(screen.queryByText('详细调用记录暂未同步。')).not.toBeInTheDocument();
  const retry = screen.getByRole('button', { name: '重试' });
  expect(retry).toHaveAttribute('data-slot', 'button');
  fireEvent.click(retry);
  expect(await screen.findByRole('button', { name: /读取文章/ })).toBeVisible();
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
  fireEvent.click(await screen.findByRole('button', { name: '展开更早步骤' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('其余步骤未能加载');
  expect(recordRow('one')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  // Two consecutive completed read_doc steps batch cleanly into one rail row and expand to show both in order
  const batchTrigger = await screen.findByRole('button', { name: /读取文章 · 2 次/ });
  fireEvent.click(batchTrigger);
  await waitFor(() => expect(recordRow('older')).toBeVisible());
  expect(
    Array.from(document.querySelectorAll<HTMLElement>('[data-slot="execution-batch"] li[data-execution-record]')).map(
      row => row.dataset.executionRecord,
    ),
  ).toEqual(['older', 'one']);
  expect(recordRow('one')).toBeVisible();
});

it('keeps the older page under the reader when the open task completes', async () => {
  const executionItems = vi.fn(async (_id: string, cursor?: string) =>
    cursor
      ? { items: [{ ...historyItem, id: 'older', name: 'execute', preview: '早先的命令' }] }
      : { items: [historyItem], nextCursor: 'before' },
  );
  const api = {
    executionItems,
    executionItem: async () => {
      throw Error('unopened detail');
    },
  };
  const view = render(<TaskProgress task={task} hasText={false} api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '展开更早步骤' }));
  expect(await screen.findByRole('button', { name: /运行代码/ })).toBeVisible();
  view.rerender(<TaskProgress task={{ ...task, status: 'completed' }} hasText api={api} />);
  await waitFor(() => expect(executionItems).toHaveBeenCalledTimes(3));
  expect(screen.getByRole('button', { name: /运行代码/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: '展开更早步骤' })).toBeNull();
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
  fireEvent.click(await screen.findByRole('button', { name: '展开更早步骤' }));
  view.rerender(<TaskProgress task={{ ...task, id: 'other' }} hasText={false} api={api} />);
  await waitFor(() => expect(recordRow('other')).toBeVisible());
  resolve({ items: [{ ...historyItem, id: 'late', preview: '旧任务迟到步骤' }] });
  await new Promise(r => setTimeout(r, 0));
  expect(recordRow('late')).not.toBeInTheDocument();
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
  const trigger = getTrigger('处理完成 · 7 分 18 秒');
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: '展开更早步骤' }));
  fireEvent.click(trigger);
  resolve({ items: [{ ...historyItem, id: 'late', preview: '关闭后迟到' }] });
  await new Promise(r => setTimeout(r, 0));
  fireEvent.click(trigger);
  expect(recordRow('late')).not.toBeInTheDocument();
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
  expect(pending).toHaveLength(1);
  fireEvent.click(getTrigger('思考中')); // collapse before the request settles
  await new Promise(resolve => setTimeout(resolve, 0));
  for (const resolve of pending) resolve({ items: [{ ...historyItem, id: 'late', preview: '关闭后的列表' }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(recordRow('late')).not.toBeInTheDocument();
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
    const trigger = getTrigger('处理完成 · 7 分 18 秒');
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: /读取文章/ }));
    expect(await screen.findByText('正在读取详情…')).toBeVisible();
    fireEvent.click(trigger);
    settle();
    await new Promise(resolve => setTimeout(resolve, 0));
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: /读取文章/ }));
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
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  expect(await screen.findByText('第一段历史')).toBeVisible();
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
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更多消息' }));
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
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更多消息' }));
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
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  fireEvent.click(await screen.findByRole('button', { name: '加载更多消息' }));
  view.rerender(<TaskProgress task={pageTask} hasText api={api} scope="B" />);
  view.rerender(<TaskProgress task={pageTask} hasText api={api} scope="A" />);
  await act(async () => resolvePage({ snapshotSequence: 7, items: [{ id: 'late', text: '旧 A 迟到页' }] }));
  expect(screen.queryByText('旧 A 迟到页')).not.toBeInTheDocument();
  expect(screen.getByText('当前页')).toBeVisible();
});

it('places actions on the outer trigger header without duplicating stats or MessageHistory and forwards file pill clicks', async () => {
  const onOpenWorkspaceFile = vi.fn();
  const api = {
    executionItems: async () => ({
      items: [
        {
          id: 'tool-1',
          taskId: 't',
          callId: 'c1',
          kind: 'tool' as const,
          name: 'write_file',
          status: 'completed' as const,
          preview: 'draw_arch.py',
          outputPreview: '',
          startedAt: '2026-11-14T00:00:02Z',
          durationMillis: 200,
          revision: 1,
        },
        {
          id: 'msg-1',
          taskId: 't',
          callId: '',
          kind: 'message' as const,
          name: 'assistant',
          status: 'completed' as const,
          preview: '先编写绘图脚本，再检查渲染效果。',
          outputPreview: '',
          startedAt: '2026-11-14T00:00:01Z',
          durationMillis: 0,
          revision: 1,
        },
      ],
    }),
    executionItem: async () => {
      throw Error('unused');
    },
    messagePage: async () => ({ snapshotSequence: 7, items: [] }),
  };
  const completed = {
    ...task,
    status: 'completed',
    toolCalls: 25,
    materials: [{ id: 'mat-1', readCharacters: 120 }],
    messageHistory: {
      snapshotSequence: 7,
      items: [{ id: 'm1', text: '先编写绘图脚本，再检查渲染效果。' }],
      nextCursor: 'more-msg',
    },
  } as unknown as PersonalTask;

  render(
    <TaskProgress
      task={completed}
      hasText
      api={api}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
      executionActions={<button type="button">查看文件与终端</button>}
    />,
  );
  // Actions sit cleanly on the outer header row even before expanding
  expect(screen.getByRole('button', { name: '查看文件与终端' })).toBeVisible();
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  fireEvent.click(await screen.findByRole('button', { name: /编写代码文件/ }));
  expect(screen.getAllByText('先编写绘图脚本，再检查渲染效果。')).toHaveLength(1);
  expect(screen.queryByRole('region', { name: '消息历史' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '加载更多消息' })).not.toBeInTheDocument();
  // Redundant inner stats bar is gone
  expect(screen.queryByText('已阅读 1 个来源')).not.toBeInTheDocument();
  expect(screen.queryByText('工具调用 25 次')).not.toBeInTheDocument();

  const text = screen.getByRole('list', { name: '执行时间线' }).textContent!;
  expect(text.indexOf('先编写绘图脚本，再检查渲染效果。')).toBeLessThan(text.indexOf('编写代码文件'));

  fireEvent.click(screen.getByRole('button', { name: '查看文件 draw_arch.py' }));
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith('draw_arch.py');
});

it('shows public reasoning inline and collapses it once streaming ends', () => {
  const streamingTask = {
    ...task,
    status: 'running',
    currentAction: 'model',
    activityEvents: [
      {
        eventId: 'th-1',
        kind: 'thinking_delta',
        payload: { text: '先对比两种架构方案的扩展性。' },
      },
    ],
  } as unknown as PersonalTask;

  const view = render(<TaskProgress task={streamingTask} hasText={false} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  const reasoningTrigger = document.querySelector('[data-slot="reasoning-trigger"]') as HTMLButtonElement;
  expect(reasoningTrigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('正在思考…')).toHaveAttribute('role', 'status');
  expect(screen.getByText('先对比两种架构方案的扩展性。')).toBeVisible();

  // Streaming thinking finishes when answer begins
  view.rerender(<TaskProgress task={streamingTask} hasText />);
  expect(reasoningTrigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('思考过程')).not.toHaveAttribute('data-slot', 'text-shimmer');

  // Clicking expands the thinking summary manually
  fireEvent.click(reasoningTrigger);
  expect(reasoningTrigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('先对比两种架构方案的扩展性。')).toBeVisible();
});

it('hides fallback MessageHistory while executionItems are loading and shows it once confirmed empty', async () => {
  let resolveItems!: (value: { items: (typeof historyItem)[] }) => void;
  const api = {
    executionItems: async () =>
      new Promise<{ items: (typeof historyItem)[] }>(resolve => {
        resolveItems = resolve;
      }),
    executionItem: async () => {
      throw Error('unused');
    },
  };
  const legacy = {
    ...task,
    status: 'completed',
    messageHistory: { snapshotSequence: 3, items: [{ id: 'legacy-1', text: '旧历史任务说明' }] },
  } as PersonalTask;

  render(<TaskProgress task={legacy} hasText api={api} />);
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  expect(screen.getByText('正在读取执行详情…')).toBeVisible();
  expect(screen.queryByText('旧历史任务说明')).not.toBeInTheDocument();

  await act(async () => resolveItems({ items: [] }));
  expect(screen.getByText('旧历史任务说明')).toBeVisible();
});

it('omits fallback MessageHistory when live executionItems already exist on an active task', () => {
  const liveTask = {
    ...task,
    status: 'running',
    messageHistory: { snapshotSequence: 1, items: [{ id: 'm1', text: '正在整理架构图。' }] },
    activityEvents: [
      {
        eventId: 'e1',
        sequence: 1,
        kind: 'activity',
        payload: {
          executionItem: {
            id: 'live-m1',
            taskId: 't',
            callId: '',
            kind: 'message',
            name: 'assistant',
            status: 'completed',
            preview: '正在整理架构图。',
            outputPreview: '',
            startedAt: '2026-11-14T00:00:00Z',
            durationMillis: 0,
            revision: 1,
          },
        },
      },
    ],
  } as unknown as PersonalTask;

  render(<TaskProgress task={liveTask} hasText={false} />);
  expect(screen.getAllByText('正在整理架构图。')).toHaveLength(1);
  expect(screen.queryByRole('region', { name: '消息历史' })).not.toBeInTheDocument();
});

it('formats sub-minute durations without 0 分', () => {
  render(
    <TaskProgress
      task={
        {
          ...task,
          status: 'completed',
          activeMillis: 6000,
          toolCalls: 4,
          materials: [
            { id: 'm1', documentId: 'd1', captureId: null, externalSource: null, readCharacters: 100 },
            { id: 'm2', documentId: 'd2', captureId: null, externalSource: null, readCharacters: 80 },
            { id: 'm3', documentId: 'd3', captureId: null, externalSource: null, readCharacters: 60 },
          ],
        } as unknown as PersonalTask
      }
      hasText
    />,
  );
  const trigger = getTrigger('处理完成 · 6 秒');
  expect(trigger).toBeVisible();
  expect(trigger.textContent).not.toContain('0 分');
});

it('shows reads inline and preserves the open record through reply and completion', () => {
  const makeStep = (index: number, status: 'completed' | 'running' = 'completed') => ({
    eventId: `ev-${index}`,
    sequence: index,
    kind: 'activity',
    payload: {
      executionItem: {
        id: `step-${index}`,
        taskId: 't',
        callId: `call-${index}`,
        kind: 'tool',
        name: 'read_doc',
        status,
        preview: `步骤 ${index}`,
        outputPreview: '',
        startedAt: `2026-11-14T00:00:0${index}Z`,
        durationMillis: 100,
        revision: 1,
      },
    },
  });
  const activityEvents = [makeStep(1), makeStep(2), makeStep(3), makeStep(4, 'running')];
  const runningTask = {
    ...task,
    status: 'running',
    currentAction: 'read_doc',
    toolCalls: 4,
    activeMillis: 4000,
    activityEvents,
  } as unknown as PersonalTask;

  const view = render(<TaskProgress task={runningTask} hasText={false} />);
  const runningTrigger = getTrigger('读取文章');
  expect(runningTrigger).toHaveAttribute('aria-expanded', 'true');
  const rail = screen.getByRole('list', { name: '执行时间线' });
  // Steps 1-3 are consecutive completed reads -> batched into 1 rail row; step 4 is still running -> separate row
  expect(rail.querySelectorAll('[data-slot="execution-batch"]')).toHaveLength(1);
  expect(within(rail).getByRole('button', { name: /读取文章 · 3 次/ })).toBeVisible();
  expect(recordRow('step-4')?.querySelector('[data-slot="execution-step"]')).toHaveAttribute('data-status', 'running');
  // Explicit user toggle preserves choice across subsequent updates
  fireEvent.click(runningTrigger);
  fireEvent.click(runningTrigger);

  // An explicit choice survives subsequent activity.
  view.rerender(<TaskProgress task={{ ...runningTask, currentAction: 'model' } as PersonalTask} hasText />);
  expect(getTrigger('正在回复')).toHaveAttribute('aria-expanded', 'true');

  // The user can still collapse and reopen the completed trace.
  const completedEvents = [makeStep(1), makeStep(2), makeStep(3), makeStep(4, 'completed')];
  view.rerender(
    <TaskProgress
      task={
        { ...runningTask, status: 'completed', currentAction: 'model', activityEvents: completedEvents } as PersonalTask
      }
      hasText
    />,
  );
  const group = screen.getByRole('group', { name: '执行步骤' });
  const completedTrigger = getTrigger('处理完成 · 4 秒');
  expect(completedTrigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(completedTrigger);
  expect(group).toHaveAttribute('data-completed-collapsed', 'true');
  expect(completedTrigger).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(completedTrigger);
  expect(completedTrigger).toHaveAttribute('aria-expanded', 'true');
  expect(group).not.toHaveAttribute('data-completed-collapsed');
  fireEvent.click(screen.getByRole('button', { name: /读取文章 · 4 次/ }));
  expect(recordRow('step-1')).toBeVisible();
  expect(recordRow('step-4')).toBeVisible();
});

it('shows cumulative task duration without mixing in the current-epoch time', () => {
  const epochTask = {
    ...task,
    id: 'task-epoch-duration',
    status: 'completed',
    toolCalls: 21,
    activeMillis: 1566000,
    executionPolicy: {
      budgetEpoch: 4,
      maxModelRequests: 30,
      maxToolCalls: 80,
      maxActiveMillis: 600000,
    },
    executionUsage: {
      modelCharges: 12,
      modelAttempts: 12,
      toolCharges: 21,
      toolAttempts: 21,
      outputTokensUsed: 1000,
      outputTokensReserved: 0,
      outputUsageUnknownAttempts: 0,
      activeMillis: 636000,
    },
  } as unknown as PersonalTask;

  render(<TaskProgress task={epochTask} hasText />);
  expect(getTrigger('处理完成 · 26 分 6 秒')).toBeInTheDocument();
  expect(screen.queryByText(/10 分 36 秒/)).not.toBeInTheDocument();
});

it('renders interim closedMessages as calm Markdown without max-h-80 scrollbox even alongside tool executionItems', () => {
  const toolOnlyTask = {
    ...task,
    status: 'running',
    currentAction: 'read_doc',
    closedMessages: [{ id: 'msg-interim', text: '我将先查阅 **设计文档** 中的接口说明。' }],
    activityEvents: [
      {
        eventId: 'ev-tool',
        sequence: 1,
        kind: 'activity',
        payload: {
          executionItem: {
            id: 'tool-1',
            taskId: 't',
            callId: 'c-1',
            kind: 'tool',
            name: 'read_doc',
            status: 'running',
            preview: '设计文档',
            outputPreview: '',
            startedAt: '2026-11-14T00:00:00Z',
            durationMillis: 0,
            revision: 1,
          },
        },
      },
    ],
  } as unknown as PersonalTask;

  render(<TaskProgress task={toolOnlyTask} hasText />);
  const historyRegion = screen.getByRole('region', { name: '消息历史' });
  expect(historyRegion.querySelector('.max-h-80')).toBeNull();
  expect(screen.getByText('设计文档', { selector: 'strong' })).toBeVisible();
  expect(getTrigger('读取文章')).toBeVisible();
});

it('shows the loaded calls inline and expands earlier pages in place on demand', async () => {
  const items = Array.from({ length: 27 }, (_, index) => ({
    ...historyItem,
    id: String(index),
    startedAt: new Date(1_000 * index).toISOString(),
    name: index % 3 === 0 ? 'execute' : index % 3 === 1 ? 'load_skill' : 'read_ref',
    preview: `详细步骤 ${index + 1}`,
  }));
  const executionItems = vi.fn(async (_id: string, cursor?: string) =>
    cursor ? { items: items.slice(0, 12).reverse() } : { items: items.slice(12).reverse(), nextCursor: 'before' },
  );
  const api = {
    executionItems,
    executionItem: vi.fn(async () => {
      throw Error('not requested');
    }),
  };
  render(<TaskProgress task={{ ...task, status: 'completed', toolCalls: 27 }} hasText api={api} />);

  expect(executionItems).not.toHaveBeenCalled();
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));
  const timeline = await screen.findByRole('list', { name: '执行时间线' });
  expect(within(timeline).getAllByRole('listitem')).toHaveLength(15);
  expect(recordRow('26')).toBeVisible();
  expect(executionItems).toHaveBeenCalledTimes(1);
  expect(api.executionItem).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '展开更早步骤' }));
  await waitFor(() => expect(recordRow('0')).toBeVisible());
  expect(screen.queryByRole('button', { name: '展开更早步骤' })).toBeNull();
});

it('finishes the requested earlier page when the live task completes while it is loading', async () => {
  let finishEarlier!: (page: { items: (typeof historyItem)[] }) => void;
  const executionItems = vi.fn(async (_id: string, cursor?: string) =>
    cursor
      ? new Promise<{ items: (typeof historyItem)[] }>(resolve => {
          finishEarlier = resolve;
        })
      : { items: [historyItem], nextCursor: 'before' },
  );
  const api = {
    executionItems,
    executionItem: vi.fn(async () => {
      throw Error('unused');
    }),
  };
  const view = render(<TaskProgress task={task} hasText={false} api={api} />);
  fireEvent.click(await screen.findByRole('button', { name: '展开更早步骤' }));
  view.rerender(<TaskProgress task={{ ...task, status: 'completed' }} hasText api={api} />);
  expect(executionItems).toHaveBeenCalledTimes(2);
  await act(async () => finishEarlier({ items: [{ ...historyItem, id: 'older', preview: '同时读取的早期步骤' }] }));
  const batchTrigger = await screen.findByRole('button', { name: /读取文章 · 2 次/ });
  fireEvent.click(batchTrigger);
  await waitFor(() => expect(recordRow('older')).toBeVisible());
  expect(executionItems).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole('button', { name: '展开更早步骤' })).toBeNull();
});

it('prioritizes the outstanding delivery over already delivered items and preserves its actual status', () => {
  const report = {
    deliveryId: 'output',
    kind: 'output',
    label: '汇总表',
    status: 'delivered',
    required: true,
  } as const;
  const gap = {
    deliveryId: 'edit',
    kind: 'document_edit',
    label: '文章修改',
    status: 'unknown',
    required: true,
  } as const;
  const done = { ...task, status: 'completed', deliveries: [report, gap] } as PersonalTask;
  const view = render(<TaskProgress task={done} hasText />);
  expect(getTrigger('文章修改 · 待核实 · 7 分 18 秒')).toBeVisible();
  view.rerender(<TaskProgress task={{ ...done, deliveries: [report] }} hasText />);
  expect(getTrigger('已交付 · 汇总表 · 7 分 18 秒')).toBeVisible();
});

it('keeps a declined proposal out of the error view and allows manual inspection', async () => {
  const rejected = { ...historyItem, name: 'write_doc', status: 'rejected' };
  const paused = {
    ...task,
    status: 'blocked',
    blocker: 'proposal_rejected',
    activityEvents: [{ kind: 'activity', eventId: 'decision', payload: { executionItem: rejected } }],
  } as PersonalTask;
  render(<TaskProgress task={paused} hasText={false} />);
  const trigger = getTrigger('已放弃本次提案');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  const call = await screen.findByRole('button', { name: /写入文章/ });
  expect(call).toHaveAccessibleDescription('写入文章 · 已拒绝');
  expect(call).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(call);
  expect(call).toHaveAttribute('aria-expanded', 'true');
});

it('names a blocked step only when its recorded error matches the task blocker', () => {
  const failure = { ...historyItem, name: 'execute', status: 'failed', errorCode: 'execution_failed' };
  const blocked = {
    ...task,
    status: 'blocked',
    blocker: 'execution_failed',
    activityEvents: [{ kind: 'activity', eventId: 'recorded-failure', payload: { executionItem: failure } }],
  } as unknown as PersonalTask;
  const view = render(<TaskProgress task={blocked} hasText={false} />);
  expect(getTrigger('运行代码 · 失败')).toBeVisible();
  view.rerender(<TaskProgress task={{ ...blocked, blocker: 'other' }} hasText={false} />);
  expect(getTrigger('任务已暂停')).toBeVisible();
});

it('maps context_compaction and renders kind=compaction items as quiet collapsible rows without pre-fetching detail', async () => {
  const compactionItem = {
    id: 'comp-step-1',
    taskId: 't',
    callId: 'c-comp',
    kind: 'compaction' as const,
    name: 'context_compaction',
    status: 'completed' as const,
    preview: '释放约 36k tokens · 压缩 5 轮',
    outputPreview: '',
    startedAt: '2026-12-04T09:00:00Z',
    durationMillis: 780,
    revision: 1,
  };
  const executionItem = vi.fn(async () => ({
    item: compactionItem,
    input: '',
    output: '### 自动交接摘要\n\n已保留材料引用与待办步骤。',
    inputTruncated: false,
    outputTruncated: false,
  }));
  const runningCompaction = {
    ...task,
    status: 'running',
    currentAction: 'context_compaction',
    activityEvents: [{ kind: 'activity', eventId: 'comp-1', payload: { executionItem: compactionItem } }],
  } as unknown as PersonalTask;

  render(
    <TaskProgress
      task={runningCompaction}
      hasText={false}
      api={{ executionItems: async () => ({ items: [compactionItem] }), executionItem }}
    />,
  );
  expect(getTrigger('正在自动压缩上下文')).toBeVisible();
  const row = recordRow('comp-step-1')!;
  expect(row).toHaveAttribute('data-execution-kind', 'compaction');
  expect(row).toHaveAttribute('data-slot', 'chain-of-thought-step');
  expect(row.querySelector('[data-slot="tool"]')).toBeNull();
  expect(executionItem).not.toHaveBeenCalled();

  fireEvent.click(within(row).getByRole('button', { name: /已自动压缩较早上下文/ }));
  expect(await within(row).findByRole('heading', { name: '自动交接摘要' })).toBeVisible();
  expect(within(row).getByText('已保留材料引用与待办步骤。')).toBeVisible();
  expect(executionItem).toHaveBeenCalledTimes(1);
});

it('batches 3x read_doc and 9x read_ref into 2 ChainOfThoughtStep rows without merging writes, compactions, or failures', async () => {
  const makeItem = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
    id,
    taskId: 't',
    callId: `call-${id}`,
    kind: 'tool' as const,
    name,
    status: 'completed' as const,
    preview: `${name}-${id}`,
    outputPreview: '',
    startedAt: '2026-12-04T10:00:00Z',
    durationMillis: 1000,
    revision: 1,
    ...overrides,
  });

  const allItems = [
    ...Array.from({ length: 3 }, (_, i) => makeItem(`docs-${i + 1}`, 'read_doc', { durationMillis: 200 })),
    ...Array.from({ length: 9 }, (_, i) => makeItem(`ref-${i + 1}`, 'read_ref', { durationMillis: 3600 })),
    makeItem('edit-1', 'edit_file', { preview: 'diagram.mmd', durationMillis: 300 }),
    makeItem('comp-1', 'context_compaction', { kind: 'compaction', preview: '压缩 4 轮', durationMillis: 500 }),
    makeItem('ref-fail', 'read_ref', {
      status: 'failed',
      preview: 'broken-ref',
      outputPreview: '找不到引用材料',
      durationMillis: 120,
    }),
  ];

  const executionItem = vi.fn(async (_taskId: string, id: string) => ({
    item: allItems.find(entry => entry.id === id)!,
    input: JSON.stringify({ id }),
    output: `detail-for-${id}`,
    inputTruncated: false,
    outputTruncated: false,
  }));

  const api = {
    executionItems: async () => ({ items: [...allItems].reverse() }),
    executionItem,
  };

  render(<TaskProgress task={{ ...task, status: 'completed', toolCalls: allItems.length }} hasText api={api} />);
  fireEvent.click(getTrigger('处理完成 · 7 分 18 秒'));

  const timeline = await screen.findByRole('list', { name: '执行时间线' });
  const topSteps = Array.from(timeline.children);
  // 2 batched read steps + 1 write + 1 compaction + 1 failed read = 5 ChainOfThoughtStep rail rows
  expect(topSteps).toHaveLength(5);
  for (const step of topSteps) {
    expect(step).toHaveAttribute('data-slot', 'chain-of-thought-step');
  }
  expect(within(timeline).getByRole('button', { name: /读取文章 · 3 次/ })).toBeVisible();
  const refBatch = within(timeline).getByRole('button', { name: /读取引用材料 · 9 次/ });
  expect(refBatch).toBeVisible();
  expect(refBatch).toHaveTextContent('32.4s');
  expect(within(timeline).getByRole('button', { name: /修改代码文件/ })).toBeVisible();
  expect(within(timeline).getByRole('button', { name: /已自动压缩较早上下文/ })).toBeVisible();
  expect(recordRow('ref-fail')).toHaveAttribute('data-status', 'error');

  // Expand the 9x read_ref batch and lazily load the 4th item's detail
  fireEvent.click(refBatch);
  const childTrigger = within(timeline).getByRole('button', { name: /read_ref-ref-4/ });
  fireEvent.click(childTrigger);
  expect(await within(timeline).findByText('detail-for-ref-4')).toBeVisible();
  expect(executionItem).toHaveBeenCalledWith('t', 'ref-4', expect.any(AbortSignal));
});

it('covers the 24 authoritative system/Harness tool names plus context_compaction, and prioritizes server displayLabel', () => {
  const authoritative = [
    'ask_user',
    'capture',
    'context_compaction',
    'delegate_tasks',
    'edit_doc',
    'edit_file',
    'execute',
    'load_skill',
    'manage_blog',
    'manage_doc',
    'manage_schedule',
    'mcp_call',
    'memory',
    'publish_output',
    'read_doc',
    'read_file',
    'read_ref',
    'render_diagram',
    'search',
    'tool_search',
    'web_fetch',
    'web_search',
    'workspace',
    'write_doc',
    'write_file',
  ];
  expect(Object.keys(TOOL_DISPLAY_LABELS).sort()).toEqual(authoritative);
  expect(toolDisplayLabel('write_doc', '服务端权威标签')).toBe('服务端权威标签');
  expect(toolDisplayLabel('preparing:tool_search')).toBe('发现工具');
  expect(toolDisplayLabel('preparing:render_diagram')).toBe('渲染图表');
  expect(toolDisplayLabel('manage_blog')).toBe('管理博客与分享');
  expect(toolDisplayLabel('prepare_document_create')).toBe('prepare_document_create');
});

it('derives autoCompacting header state for currentAction or running compaction item and deduplicates live revisions', () => {
  const runningCompactionItem = {
    id: 'comp-live-1',
    taskId: 't',
    callId: 'c-comp-1',
    kind: 'compaction' as const,
    name: 'context_compaction',
    status: 'running' as const,
    preview: '',
    outputPreview: '',
    startedAt: '2026-12-09T10:00:00Z',
    durationMillis: 0,
    revision: 1,
  };
  const completedCompactionItem = {
    ...runningCompactionItem,
    status: 'completed' as const,
    preview: '释放约 28k tokens · 压缩 4 轮',
    durationMillis: 620,
    revision: 2,
  };

  // Case 1: currentAction === 'context_compaction' sets title & moving=true even when hasText=true
  const byAction = deriveTaskProgressHeader({
    task: { ...task, status: 'running', currentAction: 'context_compaction' } as PersonalTask,
    hasText: true,
    createdSchedules: 0,
    visibleItems: [],
    timelineEntries: [],
    expanded: true,
    hasOpenWorkspaceTrace: true,
  });
  expect(byAction.autoCompacting).toBe(true);
  expect(byAction.moving).toBe(true);
  expect(byAction.title).toBe('正在自动压缩上下文');

  // Case 2: running compaction execution item sets title & moving=true even if currentAction is still 'model'
  const byRunningItem = deriveTaskProgressHeader({
    task: { ...task, status: 'running', currentAction: 'model' } as PersonalTask,
    hasText: true,
    createdSchedules: 0,
    visibleItems: [runningCompactionItem],
    timelineEntries: [{ kind: 'single', id: runningCompactionItem.id, item: runningCompactionItem }],
    expanded: true,
    hasOpenWorkspaceTrace: true,
  });
  expect(byRunningItem.autoCompacting).toBe(true);
  expect(byRunningItem.moving).toBe(true);
  expect(byRunningItem.title).toBe('正在自动压缩上下文');

  // Case 3: live task activityEvents deduplicate by item.id revision (rev 2 completed supersedes rev 1 running)
  const settledActivityTask = {
    ...task,
    status: 'running',
    currentAction: 'read_doc',
    activityEvents: [
      { eventId: 'e1', kind: 'activity', payload: { executionItem: runningCompactionItem } },
      { eventId: 'e2', kind: 'activity', payload: { executionItem: completedCompactionItem } },
    ],
  } as unknown as PersonalTask;
  expect(isTaskAutoCompacting(settledActivityTask)).toBe(false);
  expect(findCompletedAutoCompactions([runningCompactionItem, completedCompactionItem])).toEqual([
    { id: 'comp-live-1', preview: '释放约 28k tokens · 压缩 4 轮' },
  ]);
});

it('renders live auto-compaction indicator while running and clickable quiet completion pill once finished', () => {
  const onOpenTrace = vi.fn();
  const runningCompactionItem = {
    id: 'comp-run-1',
    taskId: 't',
    callId: 'c-comp',
    kind: 'compaction' as const,
    name: 'context_compaction',
    status: 'running' as const,
    preview: '',
    outputPreview: '',
    startedAt: '2026-12-09T10:00:00Z',
    durationMillis: 0,
    revision: 1,
  };
  const completedCompactionItem = {
    ...runningCompactionItem,
    status: 'completed' as const,
    preview: '释放约 36k tokens · 压缩 5 轮',
    durationMillis: 780,
    revision: 2,
  };

  // Active idle state (currentAction === 'context_compaction' before execution item arrives)
  const view = render(
    <TaskProgress
      task={{ ...task, status: 'running', currentAction: 'context_compaction', activityEvents: [] } as PersonalTask}
      hasText={false}
      onOpenWorkspaceTrace={onOpenTrace}
    />,
  );
  const idleLive = document.querySelector('[data-slot="auto-compaction-live"]');
  expect(idleLive).toBeVisible();
  expect(idleLive).toHaveTextContent('正在自动压缩上下文…');
  expect(document.querySelector('[data-slot="auto-compaction-pill"]')).toBeNull();

  // Active state with running compaction execution item in timeline
  view.rerender(
    <TaskProgress
      task={
        {
          ...task,
          status: 'running',
          currentAction: 'model',
          activityEvents: [{ eventId: 'c1', kind: 'activity', payload: { executionItem: runningCompactionItem } }],
        } as unknown as PersonalTask
      }
      hasText={false}
      onOpenWorkspaceTrace={onOpenTrace}
    />,
  );
  expect(getTrigger('正在自动压缩上下文')).toBeVisible();
  const liveBadge = document.querySelector('[data-slot="auto-compaction-live"]');
  expect(liveBadge).toBeVisible();
  expect(liveBadge).toHaveTextContent('正在自动压缩上下文…');
  expect(liveBadge?.querySelector('svg')?.getAttribute('class')).toContain('text-kb-amber');
  expect(liveBadge?.querySelector('svg')?.getAttribute('class')).toContain('motion-reduce:animate-none');

  // Completed compaction -> quiet clickable pill opens Trace view
  view.rerender(
    <TaskProgress
      task={
        {
          ...task,
          status: 'completed',
          currentAction: 'model',
          activityEvents: [{ eventId: 'c2', kind: 'activity', payload: { executionItem: completedCompactionItem } }],
        } as unknown as PersonalTask
      }
      hasText
      onOpenWorkspaceTrace={onOpenTrace}
    />,
  );
  expect(document.querySelector('[data-slot="auto-compaction-live"]')).toBeNull();
  const pill = screen.getByRole('button', { name: /已自动压缩上下文 · 释放约 36k tokens · 压缩 5 轮/ });
  expect(pill).toHaveAttribute('data-slot', 'auto-compaction-pill');
  expect(pill.className).toContain('rounded-full');
  expect(pill.className).toContain('motion-reduce:animate-none');
  fireEvent.click(pill);
  expect(onOpenTrace).toHaveBeenCalledOnce();

  // Preview absent falls back cleanly to '已自动压缩上下文'
  view.rerender(
    <TaskProgress
      task={
        {
          ...task,
          status: 'completed',
          currentAction: 'model',
          activityEvents: [
            {
              eventId: 'c3',
              kind: 'activity',
              payload: { executionItem: { ...completedCompactionItem, id: 'comp-empty', preview: '' } },
            },
          ],
        } as unknown as PersonalTask
      }
      hasText
      onOpenWorkspaceTrace={onOpenTrace}
    />,
  );
  expect(screen.getByRole('button', { name: '查看上下文压缩详情：已自动压缩上下文' })).toHaveTextContent(
    '已自动压缩上下文',
  );
});
