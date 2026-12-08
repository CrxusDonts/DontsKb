import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentConversation } from '../../../../../src/features/personal-agent/conversation/agent-conversation';
import type { PersonalTask, TaskSnapshot } from '../../../../../src/features/personal-agent/runtime/task-stream';
import type { usePersonalAgent } from '../../../../../src/features/personal-agent/runtime/use-personal-agent';
import { clearNotifications } from '../../../../../src/ui/notifications';

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return {
    ...view,
    rerender: (nextUi: ReactNode) => view.rerender(<QueryClientProvider client={client}>{nextUi}</QueryClientProvider>),
  };
}

beforeEach(() => {
  localStorage.clear();
  clearNotifications();
});

function buildTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    triggerMessageId: 'msg-1',
    goal: '请总结产品路线图',
    goalRevision: 1,
    status: 'completed',
    modelId: 'model-a',
    plan: '',
    answer: '这是第一版总结回答。',
    toolCalls: 0,
    modelRequests: 1,
    activeMillis: 1200,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:05Z',
    ...overrides,
  };
}

function buildAgent(
  snapshot: TaskSnapshot,
  overrides: Partial<Record<string, unknown>> = {},
): ReturnType<typeof usePersonalAgent> {
  return {
    owner: 'owner-1',
    origin: 'http://localhost:5174',
    conversationId: snapshot.conversation.id,
    conversation: snapshot.conversation,
    snapshot,
    connected: true,
    error: null,
    busy: false,
    approvalMode: 'default',
    approvalScope: JSON.stringify(['http://localhost:5174', 'owner-1']),
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'model-a',
        items: [{ id: 'model-a', name: '模型 A', enabled: true, archived: false }],
      },
    },
    conversationModel: {
      data: {
        revision: 2,
        selection: { source: 'personal', profileId: 'model-a' },
      },
    },
    chooseModel: vi.fn(),
    send: vi.fn(async () => ({ ok: true })),
    cancel: vi.fn(async () => {}),
    taskAction: vi.fn(async () => 'acknowledged'),
    pendingEdit: vi.fn(() => null),
    taskQueueAction: vi.fn(async () => 'acknowledged'),
    pendingQueueAction: vi.fn(() => null),
    material: vi.fn(),
    proposalApi: {
      proposal: vi.fn(async () => ({
        id: 'prop-1',
        kind: 'document_edit',
        status: 'applied',
        summary: '已写入文档',
        digest: 'digest-1',
        createdAt: '2026-12-08T10:00:03Z',
      })),
    },
    refreshAfterWrite: vi.fn(),
    markMemoryRevoked: vi.fn(),
    schedulesByTask: new Map(),
    ...overrides,
  } as unknown as ReturnType<typeof usePersonalAgent>;
}

describe('AgentConversation latest-message edit flow', () => {
  it('refills the main composer with original text and context refs, restores draft on cancel, and submits replaceTask', async () => {
    const send = vi.fn(async () => ({ ok: true as const }));
    const task = buildTask({
      proposals: [
        {
          id: 'prop-1',
          taskId: 'task-1',
          kind: 'document_edit',
          targetId: 'doc-1',
          baseRevision: 2,
          goalRevision: 1,
          status: 'applied',
          summary: '已写入文档',
          digest: 'digest-1',
          expiresAt: '2026-12-08T11:00:00Z',
          updatedAt: '2026-12-08T10:00:03Z',
        },
      ],
    });
    const snapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '产品讨论',
        sequence: 2,
        attention: [],
        createdAt: '2026-12-08T09:59:00Z',
        updatedAt: '2026-12-08T10:00:05Z',
      },
      messages: [
        {
          id: 'msg-1',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '请总结产品路线图',
          action: 'auto',
          linkedTaskId: 'task-1',
          references: [{ refType: 'document', documentId: 'doc-1', revision: 2 }],
          sentReferences: [
            {
              purpose: 'context',
              title: 'Q4 路线图',
              ref: { refType: 'document', documentId: 'doc-1', revision: 2 },
            },
          ],
          createdAt: '2026-12-08T10:00:00Z',
        },
      ],
      tasks: [task],
      references: [],
      sequence: 2,
    };

    renderWithQuery(<AgentConversation agent={buildAgent(snapshot, { send })} />);

    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(input, { target: { value: '未发送的草稿内容' } });
    expect(input).toHaveValue('未发送的草稿内容');

    fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));

    await waitFor(() => expect(input).toHaveValue('请总结产品路线图'));
    expect(screen.getByText('正在修改上一条消息')).toBeVisible();
    expect(
      screen.getByText('上一轮已保存的文档、记忆或定时任务不会自动撤销，发送后将基于当前最新状态重新生成。'),
    ).toBeVisible();
    expect(screen.getByLabelText('已附加上下文')).toHaveTextContent('Q4 路线图');
    // Original answer stays intact while editing.
    expect(screen.getByText('这是第一版总结回答。')).toBeVisible();

    // Cancel restores the previous draft losslessly.
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(input).toHaveValue('未发送的草稿内容'));
    expect(screen.queryByText('正在修改上一条消息')).not.toBeInTheDocument();
    expect(screen.getByText('这是第一版总结回答。')).toBeVisible();

    // Re-enter edit, modify text, and submit with replaceTask options.
    fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
    await waitFor(() => expect(input).toHaveValue('请总结产品路线图'));
    fireEvent.change(input, { target: { value: '请用三点总结产品路线图' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const [, goal, options] = send.mock.calls[0] as unknown as [
      string,
      string,
      { replaceTask?: { id: string; goalRevision: number; hasSideEffects?: boolean }; contexts?: { id: string }[] },
    ];
    expect(goal).toBe('请用三点总结产品路线图');
    expect(options.replaceTask).toEqual({ id: 'task-1', goalRevision: 1, hasSideEffects: true });
    expect(options.contexts?.map(item => item.id)).toEqual(['doc-1']);
  });

  it('hides superseded tasks, their trigger/steer messages, and never attaches old memoryUpdates onto the new task', () => {
    const oldTask = buildTask({
      id: 'task-old',
      triggerMessageId: 'msg-old',
      goal: '旧问题',
      answer: '旧回答',
      supersededByTaskId: 'task-new',
    });
    const newTask = buildTask({
      id: 'task-new',
      triggerMessageId: 'msg-new',
      goal: '新问题',
      answer: '新回答',
      createdAt: '2026-12-08T10:01:00Z',
      updatedAt: '2026-12-08T10:01:05Z',
    });
    const snapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '替换隔离测试',
        sequence: 5,
        attention: [],
        createdAt: '2026-12-08T09:59:00Z',
        updatedAt: '2026-12-08T10:01:05Z',
      },
      messages: [
        {
          id: 'msg-old',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '旧问题',
          linkedTaskId: 'task-old',
          references: [],
          createdAt: '2026-12-08T10:00:00Z',
        },
        {
          id: 'msg-old-steer',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          action: 'steer',
          content: '旧引导补充',
          linkedTaskId: 'task-old',
          references: [],
          createdAt: '2026-12-08T10:00:10Z',
        },
        {
          id: 'msg-new',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '新问题',
          linkedTaskId: 'task-new',
          references: [],
          createdAt: '2026-12-08T10:01:00Z',
        },
      ],
      tasks: [oldTask, newTask],
      memoryUpdates: [
        {
          taskId: 'task-old',
          source: 'tool',
          items: [{ id: 'mem-old', topic: '旧记忆', content: '旧内容', revision: 1, action: 'saved' }],
        },
      ],
      references: [],
      sequence: 5,
    };

    renderWithQuery(<AgentConversation agent={buildAgent(snapshot)} />);

    expect(screen.queryByText('旧问题')).not.toBeInTheDocument();
    expect(screen.queryByText('旧回答')).not.toBeInTheDocument();
    expect(screen.queryByText('旧引导补充')).not.toBeInTheDocument();
    expect(screen.queryByText(/记住|记忆/)).not.toBeInTheDocument();
    expect(screen.getByText('新问题')).toBeVisible();
    expect(screen.getByText('新回答')).toBeVisible();
  });

  it('automatically exits replace mode while preserving typed input if snapshot changes externally', async () => {
    const task1 = buildTask({ id: 'task-1', triggerMessageId: 'msg-1', goal: '原始问题' });
    const snapshot1: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '外部变更测试',
        sequence: 2,
        attention: [],
        createdAt: '2026-12-08T09:59:00Z',
        updatedAt: '2026-12-08T10:00:05Z',
      },
      messages: [
        {
          id: 'msg-1',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '原始问题',
          linkedTaskId: 'task-1',
          references: [],
          createdAt: '2026-12-08T10:00:00Z',
        },
      ],
      tasks: [task1],
      references: [],
      sequence: 2,
    };

    const view = renderWithQuery(<AgentConversation agent={buildAgent(snapshot1)} />);
    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });

    fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
    await waitFor(() => expect(screen.getByText('正在修改上一条消息')).toBeVisible());
    fireEvent.change(input, { target: { value: '正在修改中的重要草稿' } });

    // Another tab adds a newer task.
    const task2 = buildTask({
      id: 'task-2',
      triggerMessageId: 'msg-2',
      goal: '另一端新发的消息',
      createdAt: '2026-12-08T10:02:00Z',
      updatedAt: '2026-12-08T10:02:05Z',
    });
    const snapshot2: TaskSnapshot = {
      ...snapshot1,
      sequence: 3,
      tasks: [task1, task2],
      messages: [
        ...snapshot1.messages,
        {
          id: 'msg-2',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '另一端新发的消息',
          linkedTaskId: 'task-2',
          references: [],
          createdAt: '2026-12-08T10:02:00Z',
        },
      ],
    };

    view.rerender(<AgentConversation agent={buildAgent(snapshot2)} />);

    await waitFor(() => expect(screen.queryByText('正在修改上一条消息')).not.toBeInTheDocument());
    expect(input).toHaveValue('正在修改中的重要草稿');
  });

  it('restores user input without replaceTask on 409 operation_conflict so the user can confirm and resend', async () => {
    const send = vi.fn(async () => ({
      ok: false as const,
      status: 'rejected' as const,
      code: 'operation_conflict',
      reason: '上一条消息状态已变化，请确认后重发',
    }));
    const task = buildTask({ id: 'task-1', triggerMessageId: 'msg-1', goal: '旧问题' });
    const snapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '冲突恢复',
        sequence: 2,
        attention: [],
        createdAt: '2026-12-08T09:59:00Z',
        updatedAt: '2026-12-08T10:00:05Z',
      },
      messages: [
        {
          id: 'msg-1',
          conversationId: 'conv-1',
          role: 'user',
          kind: 'user_input',
          content: '旧问题',
          linkedTaskId: 'task-1',
          references: [],
          createdAt: '2026-12-08T10:00:00Z',
        },
      ],
      tasks: [task],
      references: [],
      sequence: 2,
    };

    renderWithQuery(<AgentConversation agent={buildAgent(snapshot, { send })} />);
    const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });

    fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
    await waitFor(() => expect(input).toHaveValue('旧问题'));
    fireEvent.change(input, { target: { value: '改完准备重发的内容' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(input).toHaveValue('改完准备重发的内容'));
    expect(screen.queryByText('正在修改上一条消息')).not.toBeInTheDocument();
  });
});
