import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskRow } from '../../../../../src/features/personal-agent/messages/task-row';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

vi.mock('../../../../../src/features/personal-agent/messages/task-message', () => ({
  TaskMessage: ({
    executionActions,
    delegatedTasks,
    onOpenWorkspaceTrace,
    assistantExtras,
  }: {
    executionActions: React.ReactNode;
    delegatedTasks?: React.ReactNode;
    onOpenWorkspaceTrace?: () => void;
    assistantExtras?: React.ReactNode;
  }) => (
    <div>
      {executionActions}
      {delegatedTasks}
      {onOpenWorkspaceTrace && (
        <button type="button" onClick={onOpenWorkspaceTrace}>
          过程与耗时
        </button>
      )}
      {assistantExtras}
    </div>
  ),
}));

function openProcessDetails() {
  fireEvent.click(screen.getByRole('button', { name: '过程与耗时' }));
  const sheet = screen.getByRole('dialog', { name: '执行过程' });
  fireEvent.click(within(sheet).getByText('用量与任务信息'));
  return sheet;
}

for (const [status, label] of [
  ['not_started', '尚未使用执行环境'],
  ['creating', '正在创建隔离环境'],
  ['running', '正在隔离环境中运行'],
  ['closing', '正在释放执行环境'],
  ['closed', '执行环境已释放'],
  ['failed', '执行环境启动失败'],
  ['unknown', '执行结果尚未核实'],
] as const) {
  it(`shows the factual ${status} state in unified process details`, () => {
    const task = {
      id: 'task',
      goal: '代码任务',
      status: 'completed',
      goalRevision: 1,
      materials: [],
      proposals: [],
      deliveries: [],
      modelRequests: 1,
      toolCalls: 1,
      activeMillis: 1,
      historyTurns: 0,
      historyOmitted: 0,
      sandbox: { status, resumable: false },
    } as unknown as PersonalTask;
    render(
      <TaskRow
        task={task}
        busy={false}
        cancel={vi.fn()}
        action={vi.fn()}
        material={vi.fn()}
        pendingEdit={() => null}
        proposalApi={{} as never}
        approvalScope="scope"
        refreshAfterWrite={vi.fn()}
      />,
    );
    const sheet = openProcessDetails();
    expect(within(sheet).getByText(new RegExp(label))).toBeVisible();
    expect(screen.queryByText(/正在处理沙箱状态/)).not.toBeInTheDocument();
  });
}

it('omits noisy info details icon and leaves stopping to the composer', () => {
  render(
    <TaskRow
      task={{ id: 't', goal: '运行任务', status: 'running', materials: [], proposals: [] } as unknown as PersonalTask}
      busy={false}
      cancel={vi.fn()}
      action={vi.fn()}
      material={vi.fn()}
      pendingEdit={() => null}
      proposalApi={{} as never}
      approvalScope="scope"
      refreshAfterWrite={vi.fn()}
    />,
  );
  expect(screen.queryByRole('button', { name: /^停止$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '执行详情' })).not.toBeInTheDocument();
});

it('shows the task frozen limits and current-round actual attempts in unified process panel', () => {
  const task = {
    id: 'task',
    goal: '架构图',
    status: 'completed',
    goalRevision: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    modelRequests: 200,
    toolCalls: 300,
    activeMillis: 2000,
    historyTurns: 0,
    historyOmitted: 0,
    executionPolicy: {
      budgetEpoch: 2,
      limits: { modelRequests: 128, toolCalls: 512, activeMillis: 3600000, outputTokens: 1048576 },
    },
    executionUsage: { modelAttempts: 3, toolAttempts: 5 },
  } as unknown as PersonalTask;
  render(
    <TaskRow
      task={task}
      busy={false}
      cancel={vi.fn()}
      action={vi.fn()}
      material={vi.fn()}
      pendingEdit={() => null}
      proposalApi={{} as never}
      approvalScope="scope"
      refreshAfterWrite={vi.fn()}
    />,
  );
  const details = openProcessDetails();
  expect(within(details).getByLabelText('本次处理请求次数')).not.toHaveTextContent('用时');
  expect(within(details).getByText('2 秒')).toBeVisible();
  expect(within(details).getByText('3 次')).toBeVisible();
  expect(within(details).getByText('5 次')).toBeVisible();
  expect(within(details).getByText('128 次')).toBeVisible();
  expect(within(details).getByText('512 次')).toBeVisible();
  expect(within(details).getByText('60 分钟')).toBeVisible();
  expect(within(details).queryByText(/32 次工具调用|300 秒/)).not.toBeInTheDocument();
});

it('shows retained output allowance and unknown requests without presenting zero as verified consumption', () => {
  const task = {
    id: 'task',
    goal: '架构图',
    status: 'completed',
    goalRevision: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    modelRequests: 3,
    toolCalls: 4,
    activeMillis: 1000,
    historyTurns: 0,
    historyOmitted: 0,
    executionUsage: {
      modelAttempts: 3,
      toolAttempts: 4,
      modelCharges: 3,
      toolCharges: 4,
      outputTokensUsed: 0,
      outputTokensReserved: 49152,
      outputUsageUnknownAttempts: 3,
    },
  } as unknown as PersonalTask;
  render(
    <TaskRow
      task={task}
      busy={false}
      cancel={vi.fn()}
      action={vi.fn()}
      material={vi.fn()}
      pendingEdit={() => null}
      proposalApi={{} as never}
      approvalScope="scope"
      refreshAfterWrite={vi.fn()}
    />,
  );
  const sheet = openProcessDetails();
  const usage = within(sheet).getByLabelText('输出用量');
  expect(within(usage).getByText('保留额度')).toBeVisible();
  expect(within(usage).getByText('49,152 tokens')).toBeVisible();
  expect(within(usage).getByText('用量未知')).toBeVisible();
  expect(within(usage).getByText('3 次请求')).toBeVisible();
  expect(within(usage).queryByText('已核对输出')).not.toBeInTheDocument();
  expect(within(usage).queryByText('0 tokens')).not.toBeInTheDocument();
});

it('renders delegated goals and authoritative results inside assistantExtras', () => {
  const base = {
    id: 'parent',
    goal: '整理调查',
    status: 'running',
    goalRevision: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    modelRequests: 1,
    toolCalls: 1,
    activeMillis: 1,
  } as unknown as PersonalTask;
  const delegatedTasks = [
    { id: 'a', goal: '核对韩文来源', status: 'running', summary: null },
    { id: 'b', goal: '汇总四月数据', status: 'succeeded', summary: '共核对三份报表。' },
    { id: 'c', goal: '读取旧记录', status: 'failed', summary: null },
    { id: 'd', goal: '分析备用来源', status: 'cancelled', summary: null },
  ] as const;
  const row = (task: PersonalTask) => (
    <TaskRow
      task={task}
      busy={false}
      cancel={vi.fn()}
      action={vi.fn()}
      material={vi.fn()}
      pendingEdit={() => null}
      proposalApi={{} as never}
      approvalScope="scope"
      refreshAfterWrite={vi.fn()}
    />
  );

  const { rerender } = render(row(base));
  expect(screen.queryByRole('region', { name: '子任务' })).not.toBeInTheDocument();
  const active = { ...base, delegatedTasks: [...delegatedTasks] };
  rerender(row(active));
  const list = within(screen.getByRole('region', { name: '子任务' }));
  expect(list.getByRole('list').children).toHaveLength(4);
  for (const [goal, status] of [
    ['核对韩文来源', 'running'],
    ['汇总四月数据', 'done'],
    ['读取旧记录', 'error'],
    ['分析备用来源', 'cancelled'],
  ] as const) {
    const rowEl = list.getByText(goal).closest('[data-slot="subagent-row"]');
    expect(rowEl).toHaveAttribute('data-status', status);
  }
  expect(list.queryByText('共核对三份报表。')).not.toBeInTheDocument();
  expect(list.getByText('正在执行…')).toBeVisible();
  expect(list.getByText('子任务执行失败')).toBeVisible();
  expect(list.getByText('已手动停止')).toBeVisible();
  rerender(
    row({
      ...active,
      delegatedTasks: [
        { ...delegatedTasks[0], status: 'succeeded', summary: '已确认原始出处。' },
        ...delegatedTasks.slice(1),
      ],
    }),
  );
  expect(list.getByText('核对韩文来源').closest('[data-slot="subagent-row"]')).toHaveAttribute('data-status', 'done');
  expect(list.queryByText('已确认原始出处。')).not.toBeInTheDocument();
});
