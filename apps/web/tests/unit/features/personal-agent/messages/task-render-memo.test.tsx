import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const markdownSpy = vi.hoisted(() => vi.fn());

vi.mock('react-markdown', async importOriginal => {
  const actual = await importOriginal<typeof import('react-markdown')>();
  return {
    ...actual,
    default: (props: Parameters<typeof actual.default>[0]) => {
      markdownSpy(props.children);
      return actual.default(props);
    },
  };
});

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/personal-agent/composer/agent-composer', () => ({
  AgentComposer: () => null,
}));

import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import { TaskMessage } from '../../../../../src/features/personal-agent/messages/task-message';
import {
  applyTaskEvent,
  type PersonalTask,
  retainActivity,
  type TaskSnapshot,
} from '../../../../../src/features/personal-agent/runtime/task-stream';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';

function createTask(overrides: Partial<PersonalTask>): PersonalTask {
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    goal: '问题',
    goalRevision: 1,
    status: 'completed',
    modelId: 'm1',
    plan: '',
    toolCalls: 0,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    modelRequests: 1,
    activeMillis: 100,
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: '2026-11-21T00:00:00Z',
    updatedAt: '2026-11-21T00:00:00Z',
    ...overrides,
  };
}

describe('TaskRow and TaskMessage streaming memoization', () => {
  beforeEach(() => {
    markdownSpy.mockClear();
  });

  it.each(['proposal_rejected', 'revision_conflict'])('keeps real delivery gaps visible after %s', blocker => {
    const task = createTask({
      status: 'blocked',
      blocker,
      deliveries: [
        { deliveryId: 'answer', kind: 'answer', label: '回答用户问题', required: true, status: 'incomplete' },
        { deliveryId: 'file', kind: 'output', label: '交接报告', required: true, status: 'unknown' },
      ],
    });
    const props = { busy: false, pending: null, save: vi.fn(), read: vi.fn(), isLatest: true };
    render(<TaskMessage {...props} task={task} />);
    expect(screen.queryByText('回答用户问题')).toBeNull();
    expect(screen.getByRole('list', { name: '未完成交付项' })).toHaveTextContent('交接报告待核实');
    expect(screen.queryByRole('button', { name: '继续任务' })).toBeNull();
  });

  it('removes the delivery warning when a task retries with an approved proposal in its snapshot', () => {
    const task = createTask({
      status: 'blocked',
      blocker: 'model_output_incomplete',
      proposals: [{ id: 'applied-proposal', status: 'applied' }] as PersonalTask['proposals'],
      deliveries: [
        {
          deliveryId: 'answer',
          kind: 'answer',
          label: '回答用户问题',
          required: true,
          status: 'incomplete',
          reason: 'model_output_incomplete',
          nextAction: 'provide_final_answer',
        },
      ],
    });
    const props = { busy: false, pending: null, save: vi.fn(), read: vi.fn(), isLatest: true };
    const view = render(<TaskMessage {...props} task={task} />);
    expect(screen.getByRole('list', { name: '未完成交付项' })).toBeInTheDocument();
    view.rerender(<TaskMessage {...props} task={{ ...task, status: 'running' }} />);
    expect(screen.queryByRole('list', { name: '未完成交付项' })).not.toBeInTheDocument();
    expect(screen.queryByText(/provide_final_answer|模型未能完整返回/)).not.toBeInTheDocument();
  });

  it('does not re-parse historical task Markdown when the latest task receives streaming deltas', () => {
    const historyTask = createTask({
      id: 'task-history',
      goal: '历史问题',
      status: 'completed',
      answer: '历史已完成回答内容',
    });
    const streamingTask = createTask({
      id: 'task-live',
      goal: '流式问题',
      status: 'running',
      currentMessageId: 'msg-1',
      currentText: '第一段',
    });
    const initialSnapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '会话',
        sequence: 1,
        attention: [],
        createdAt: '2026-11-21T00:00:00Z',
        updatedAt: '2026-11-21T00:00:00Z',
      },
      messages: [],
      tasks: [historyTask, streamingTask],
      references: [],
      sequence: 1,
    };

    const stableAgentBase = {
      owner: 'owner-1',
      origin: 'https://example.test',
      conversationId: 'conv-1',
      selectionReady: true,
      connected: true,
      error: null,
      busy: false,
      catalog: {
        isPending: false,
        isError: false,
        data: {
          revision: 1,
          defaultProfileId: 'p1',
          items: [{ id: 'p1', name: '模型', enabled: true, archived: false }],
        },
        refetch: vi.fn(),
      },
      conversationModel: { data: null, isError: false, refetch: vi.fn() },
      chooseModel: vi.fn(),
      retryModel: vi.fn(),
      modelBusy: false,
      modelError: null,
      pendingModel: undefined,
      pendingCreate: null,
      skillsApi: {},
      create: vi.fn(),
      send: vi.fn(),
      cancel: vi.fn(async () => {}),
      taskAction: vi.fn(async () => 'acknowledged' as const),
      pendingEdit: vi.fn(() => null),
      material: vi.fn(),
      proposalApi: {},
      approvalScope: 'scope-1',
      refreshAfterWrite: vi.fn(),
      searchContext: vi.fn(),
      retry: vi.fn(),
    };

    const makeAgent = (snapshot: TaskSnapshot) =>
      ({
        ...stableAgentBase,
        snapshot,
      }) as unknown as ReturnType<typeof usePersonalAgent>;

    const view = render(
      <AgentConversation
        agent={makeAgent(initialSnapshot)}
        onOpenWorkspaceOutput={vi.fn()}
        onOpenWorkspaceFiles={vi.fn()}
        onOpenWorkspaceFile={vi.fn()}
      />,
    );

    expect(screen.getByText('历史已完成回答内容')).toBeVisible();
    expect(screen.getByText('第一段')).toBeVisible();
    expect(markdownSpy.mock.calls.filter(([text]) => text === '历史已完成回答内容')).toHaveLength(1);
    expect(markdownSpy.mock.calls.filter(([text]) => text === '第一段')).toHaveLength(1);

    // Simulate two streaming token updates AND fresh parent workspace callback closures.
    const next1 = retainActivity(
      applyTaskEvent(initialSnapshot, {
        schemaVersion: 2,
        eventId: 'ev-2',
        conversationId: 'conv-1',
        taskId: 'task-live',
        sequence: 2,
        occurredAt: '2026-11-21T00:00:01Z',
        kind: 'message_delta',
        payload: { messageId: 'msg-1', text: '，第二段' },
      }),
      initialSnapshot,
    );
    view.rerender(
      <AgentConversation
        agent={makeAgent(next1)}
        onOpenWorkspaceOutput={vi.fn()}
        onOpenWorkspaceFiles={vi.fn()}
        onOpenWorkspaceFile={vi.fn()}
      />,
    );

    const next2 = retainActivity(
      applyTaskEvent(next1, {
        schemaVersion: 2,
        eventId: 'ev-3',
        conversationId: 'conv-1',
        taskId: 'task-live',
        sequence: 3,
        occurredAt: '2026-11-21T00:00:02Z',
        kind: 'message_delta',
        payload: { messageId: 'msg-1', text: '，第三段' },
      }),
      next1,
    );
    view.rerender(
      <AgentConversation
        agent={makeAgent(next2)}
        onOpenWorkspaceOutput={vi.fn()}
        onOpenWorkspaceFiles={vi.fn()}
        onOpenWorkspaceFile={vi.fn()}
      />,
    );

    expect(screen.getByText('第一段，第二段，第三段')).toBeVisible();
    // Historical task Markdown was parsed only once across all streaming updates.
    expect(markdownSpy.mock.calls.filter(([text]) => text === '历史已完成回答内容')).toHaveLength(1);
  });

  it('memoizes Markdown parsing inside TaskMessage when unrelated props change', () => {
    const task = createTask({ answer: '稳定回答正文' });
    const save = vi.fn(async () => 'acknowledged' as const);
    const read = vi.fn();

    const view = render(<TaskMessage task={task} busy={false} pending={null} save={save} read={read} />);
    expect(markdownSpy).toHaveBeenCalledTimes(1);

    view.rerender(<TaskMessage task={task} busy={true} pending={null} save={save} read={read} isLatest />);
    expect(markdownSpy).toHaveBeenCalledTimes(1);
  });
});
