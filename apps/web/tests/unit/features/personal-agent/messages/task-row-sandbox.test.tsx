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
