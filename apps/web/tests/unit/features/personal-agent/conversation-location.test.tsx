import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../src/features/personal-agent/conversation/agent-conversation';
import type { usePersonalAgent } from '../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/personal-agent/composer/agent-composer', () => ({
  AgentComposer: () => <textarea aria-label="输入" />,
}));
vi.mock('../../../../src/features/personal-agent/messages/task-row', () => ({
  TaskRow: ({ task }: { task: { id: string } }) => (
    <article data-row-key={task.id} tabIndex={-1} aria-label={task.id}>
      <section data-proposal-id="proposal" tabIndex={-1} aria-label="审批内容">
        <button type="button">确认写入</button>
      </section>
    </article>
  ),
}));
const scrollIntoView = vi.fn();
HTMLElement.prototype.scrollIntoView = scrollIntoView;
function agent(conversation = 'target', status = 'waiting_confirmation', proposalStatus = 'pending') {
  return {
    owner: 'owner',
    origin: 'http://localhost',
    conversationId: 'target',
    snapshot: {
      conversation: { id: conversation },
      tasks: [{ id: 'task', status, proposals: [{ id: 'proposal', status: proposalStatus }] }],
    },
    models: { data: [{ available: true }] },
    busy: false,
  } as unknown as ReturnType<typeof usePersonalAgent>;
}
const location = { conversationId: 'target', taskId: 'task', proposalId: 'proposal', requestKey: 'first' };
it('waits for the correct snapshot, focuses the exact approval, and never focuses its action', async () => {
  const view = render(<AgentConversation agent={agent('previous')} focusTarget={location} />);
  expect(screen.getByRole('region', { name: '审批内容' })).not.toHaveFocus();
  view.rerender(<AgentConversation agent={agent()} focusTarget={location} />);
  await waitFor(() => expect(screen.getByRole('region', { name: '审批内容' })).toHaveFocus());
  expect(screen.getByRole('button', { name: '确认写入' })).not.toHaveFocus();
  screen.getByRole('textbox').focus();
  view.rerender(<AgentConversation agent={agent()} focusTarget={location} />);
  expect(screen.getByRole('textbox')).toHaveFocus();
  view.rerender(<AgentConversation agent={agent()} focusTarget={{ ...location, requestKey: 'second' }} />);
  await waitFor(() => expect(screen.getByRole('region', { name: '审批内容' })).toHaveFocus());
});
it('explains missing targets without selecting another task or approval', async () => {
  render(<AgentConversation agent={agent()} focusTarget={{ ...location, proposalId: 'missing' }} />);
  expect(await screen.findByText('这项审批已不可用，请查看任务中的最新记录。')).toBeVisible();
  expect(screen.getByRole('button', { name: '确认写入' })).not.toHaveFocus();
});
it('task hints focus the task itself', async () => {
  render(<AgentConversation agent={agent('target', 'running')} focusTarget={{ ...location, proposalId: undefined }} />);
  await waitFor(() => expect(screen.getByRole('article', { name: 'task' })).toHaveFocus());
});
it('waits for the navigation sheet to close before handing focus to the task', async () => {
  const sheet = document.createElement('div');
  sheet.dataset.slot = 'sheet-content';
  sheet.dataset.state = 'open';
  document.body.append(sheet);
  render(<AgentConversation agent={agent()} focusTarget={location} />);
  await new Promise(resolve => setTimeout(resolve, 35));
  expect(screen.getByRole('region', { name: '审批内容' })).not.toHaveFocus();
  sheet.remove();
  await waitFor(() => expect(screen.getByRole('region', { name: '审批内容' })).toHaveFocus());
});
it('restores the same target after ordinary navigation and browser back', async () => {
  const view = render(<AgentConversation agent={agent()} focusTarget={location} />);
  await waitFor(() => expect(screen.getByRole('region', { name: '审批内容' })).toHaveFocus());
  view.rerender(<AgentConversation agent={agent()} />);
  screen.getByRole('textbox').focus();
  view.rerender(<AgentConversation agent={agent()} focusTarget={location} />);
  await waitFor(() => expect(screen.getByRole('region', { name: '审批内容' })).toHaveFocus());
});

it.each(['executing', 'unknown'])('does not describe %s external operations as resolved approvals', async status => {
  render(<AgentConversation agent={agent('target', 'waiting_confirmation', status)} focusTarget={location} />);
  expect(await screen.findByText('这项操作正在执行或核实，请查看原记录。')).toBeVisible();
});
it('waits for approval content to settle before scrolling and focusing', async () => {
  render(<AgentConversation agent={agent()} focusTarget={location} />);
  const target = screen.getByRole('region', { name: '审批内容' });
  target.dataset.locationReady = 'false';
  await new Promise(resolve => setTimeout(resolve, 35));
  expect(target).not.toHaveFocus();
  target.dataset.locationReady = 'true';
  await waitFor(() => expect(target).toHaveFocus());
});
