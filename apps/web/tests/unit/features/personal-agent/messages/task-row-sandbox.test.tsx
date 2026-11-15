import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskRow } from '../../../../../src/features/personal-agent/messages/task-row';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

vi.mock('../../../../../src/features/personal-agent/messages/task-message', () => ({
  taskKindLabels: { agent: '个人 Agent' },
  TaskMessage: ({ executionActions }: { executionActions: React.ReactNode }) => <div>{executionActions}</div>,
}));
for (const [status, label] of [
  ['not_started', '尚未使用执行环境'],
  ['creating', '正在创建隔离环境'],
  ['running', '正在隔离环境中运行'],
  ['closing', '正在释放执行环境'],
  ['closed', '执行环境已释放'],
  ['failed', '执行环境启动失败'],
  ['unknown', '执行结果尚未核实'],
] as const) {
  it(`shows the factual ${status} state in task details`, () => {
    const task = {
      id: 'task',
      goal: '代码任务',
      kind: 'agent',
      status: 'completed',
      goalRevision: 1,
      materials: [],
      proposals: [],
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
    fireEvent.click(screen.getByRole('button', { name: '执行详情' }));
    expect(within(screen.getByRole('dialog', { name: '任务详情' })).getByText(new RegExp(label))).toBeVisible();
    expect(screen.queryByText(/正在处理沙箱状态/)).not.toBeInTheDocument();
  });
}
it('leaves stopping to the composer instead of duplicating it in the message', () => {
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
  expect(screen.getByRole('button', { name: '执行详情' })).toBeVisible();
});

it('shows the task frozen limits and current-round actual attempts instead of legacy constants', () => {
  const task = {
    id: 'task',
    goal: '架构图',
    kind: 'agent',
    status: 'completed',
    goalRevision: 1,
    materials: [],
    proposals: [],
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
  fireEvent.click(screen.getByRole('button', { name: '执行详情' }));
  const details = screen.getByRole('dialog', { name: '任务详情' });
  expect(within(details).getByText('本次处理用量')).toBeVisible();
  expect(within(details).getByLabelText('本次处理请求次数')).not.toHaveTextContent('用时');
  expect(within(details).getByText('任务累计用时 2 秒')).toBeVisible();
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
    kind: 'agent',
    status: 'completed',
    goalRevision: 1,
    materials: [],
    proposals: [],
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
  fireEvent.click(screen.getByRole('button', { name: '执行详情' }));
  const usage = within(screen.getByRole('dialog', { name: '任务详情' })).getByRole('group', { name: '输出用量' });
  expect(within(usage).getByText('保留额度')).toBeVisible();
  expect(within(usage).getByText('49,152 tokens')).toBeVisible();
  expect(within(usage).getByText('用量未知')).toBeVisible();
  expect(within(usage).getByText('3 次请求')).toBeVisible();
  expect(within(usage).queryByText('已核对输出')).not.toBeInTheDocument();
  expect(within(usage).queryByText('0 tokens')).not.toBeInTheDocument();
});
