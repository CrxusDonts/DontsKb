import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../src/features/personal-agent/conversation/agent-conversation';
import type { WorkRef } from '../../../../src/features/personal-agent/runtime/task-stream';
import type { usePersonalAgent } from '../../../../src/features/personal-agent/runtime/use-personal-agent';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/personal-agent/composer/agent-composer', () => ({
  AgentComposer: () => <textarea aria-label="输入" />,
}));
vi.mock('../../../../src/features/personal-agent/messages/task-row', () => ({
  TaskRow: ({ task, onOpenWorkRef }: { task: { id: string }; onOpenWorkRef: (ref: WorkRef) => void }) => (
    <article data-row-key={task.id} tabIndex={-1} aria-label={task.id}>
      <button type="button" onClick={() => onOpenWorkRef({ refType: 'task', taskId: task.id, goalRevision: 1 })}>
        关联任务
      </button>
      <button
        type="button"
        onClick={() => onOpenWorkRef({ refType: 'proposal', proposalId: 'proposal', proposalKind: 'edit' })}
      >
        关联提案
      </button>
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
it('respects the current motion preference when following inline task and approval references', () => {
  let reduce = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  try {
    render(<AgentConversation agent={agent()} />);
    fireEvent.click(screen.getByRole('button', { name: '关联任务' }));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'smooth' });
    reduce = true;
    fireEvent.click(screen.getByRole('button', { name: '关联任务' }));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
    fireEvent.click(screen.getByRole('button', { name: '关联提案' }));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', behavior: 'instant' });
    expect(screen.getByRole('button', { name: '确认写入' })).not.toHaveFocus();
  } finally {
    vi.unstubAllGlobals();
  }
});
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

it.each(['wheel', 'touch', 'pointer', 'keyboard'])(
  'keeps a located approval visible until the user scrolls with %s',
  async gesture => {
    const callbacks: ResizeObserverCallback[] = [];
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe(node: Element) {
          observed.push(node);
        }
        disconnect() {}
      },
    );
    try {
      render(<AgentConversation agent={agent()} focusTarget={location} />);
      const target = screen.getByRole('region', { name: '审批内容' });
      await waitFor(() => expect(target).toHaveFocus());
      const log = screen.getByRole('log', { name: 'Agent 对话' });
      vi.spyOn(log, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 400, height: 400 } as DOMRect);
      const bounds = vi
        .spyOn(target, 'getBoundingClientRect')
        .mockReturnValue({ top: 250, bottom: 450, height: 200 } as DOMRect);
      await act(async () => callbacks.forEach(callback => callback([], {} as ResizeObserver)));
      expect(log.scrollTop).toBe(50);
      expect(observed).toContain(log);
      if (gesture === 'wheel') fireEvent.wheel(log);
      else if (gesture === 'touch') fireEvent.touchStart(log);
      else if (gesture === 'pointer') fireEvent.pointerDown(log);
      else fireEvent.keyDown(log, { key: 'PageDown' });
      bounds.mockReturnValue({ top: 300, bottom: 500, height: 200 } as DOMRect);
      await act(async () => callbacks.forEach(callback => callback([], {} as ResizeObserver)));
      expect(log.scrollTop).toBe(50);
      expect(target).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it('keeps a cleared model selection readable so a personal model can be chosen', () => {
  const cleared = {
    ...agent(),
    conversationModel: { data: { revision: 5, selection: null } },
  } as unknown as ReturnType<typeof usePersonalAgent>;
  expect(() => render(<AgentConversation agent={cleared} />)).not.toThrow();
  expect(screen.getByRole('textbox', { name: '输入' })).toBeVisible();
});
