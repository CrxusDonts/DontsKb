import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskBanner } from '../../../../src/features/personal-agent/messages/task-banner';

const props = { busy: false, onEdit: vi.fn(), cancel: vi.fn(), resume: vi.fn() };
it('offers edit and cancellation for queued tasks', () => {
  render(<TaskBanner {...props} status="queued" />);
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  expect(props.onEdit).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(props.cancel).toHaveBeenCalledTimes(1);
});
it('resumes blocked tasks with explicit new budget notice', () => {
  render(<TaskBanner {...props} status="blocked" blocker="execution_interrupted" />);
  expect(screen.getByRole('status')).toHaveTextContent('新预算');
  fireEvent.click(screen.getByRole('button', { name: '继续任务' }));
  expect(props.resume).toHaveBeenCalledTimes(1);
});
it('states an unspecified budget truthfully and allows resuming', () => {
  render(<TaskBanner {...props} status="blocked" blocker="agent_budget_exhausted" />);
  expect(screen.getByRole('status')).toHaveTextContent('执行预算已用尽');
  expect(screen.getByRole('status')).not.toHaveTextContent('服务端');
  expect(screen.getByRole('status')).not.toHaveTextContent('具体耗尽项');
});
it('shows stopped content retention and no decision buttons', () => {
  render(<TaskBanner {...props} status="cancelled" />);
  expect(screen.getByRole('status')).toHaveTextContent('已停止');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('disables actions while busy and renders nothing for completed tasks', () => {
  const view = render(<TaskBanner {...props} status="queued" busy />);
  expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  view.rerender(<TaskBanner {...props} status="completed" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it.each([
  ['tavily_research_pending', 'Tavily 研究仍在运行'],
  ['tavily_research_unknown', 'Tavily 研究提交结果未知'],
  ['tavily_research_failed', 'Tavily 研究失败'],
])('explains the remote research blocker %s', (blocker, message) => {
  render(<TaskBanner {...props} status="blocked" blocker={blocker} />);
  expect(screen.getByRole('status')).toHaveTextContent(message);
});

it('presents an explicit stop as a neutral stopped state instead of a blocker', () => {
  render(<TaskBanner {...props} status="blocked" blocker="execution_stopped" />);
  expect(screen.getByRole('status')).not.toHaveTextContent('受阻');
  expect(screen.getByRole('status')).toHaveTextContent('已停止');
});
