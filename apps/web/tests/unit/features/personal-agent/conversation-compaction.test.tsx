import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConversationCompactionPopover,
  getConversationCompactionState,
} from '../../../../src/features/personal-agent/conversation/conversation-compaction-popover';
import { CompactionSummaryDivider } from '../../../../src/features/personal-agent/messages/compaction-summary-divider';
import type { ConversationMessage, PersonalTask } from '../../../../src/features/personal-agent/runtime/task-stream';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    goal: '分析文档结构',
    goalRevision: 1,
    status: 'completed',
    modelId: 'm-1',
    plan: '',
    toolCalls: 1,
    modelRequests: 1,
    activeMillis: 1000,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:01:00Z',
    ...overrides,
  } as PersonalTask;
}

function makeMessage(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    role: 'system',
    kind: 'compaction_summary',
    content: '## 阶段交接\n\n- 已完成接口对齐',
    references: [],
    compactionMeta: {
      compactedTurns: 4,
      sourceChars: 15000,
      summaryChars: 600,
      instruction: null,
    },
    createdAt: '2026-12-04T10:02:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  clearNotifications();
});

describe('getConversationCompactionState', () => {
  it('disables when snapshot is missing, empty, active, or has no new terminal task since last compaction', () => {
    expect(getConversationCompactionState({ tasks: [], messages: [], hasSnapshot: false, compacting: false })).toEqual({
      disabled: true,
      reason: '正在读取会话记录',
    });

    expect(getConversationCompactionState({ tasks: [], messages: [], hasSnapshot: true, compacting: false })).toEqual({
      disabled: true,
      reason: '当前暂无可压缩的对话历史',
    });

    for (const status of ['running', 'queued', 'stopping', 'waiting_confirmation'] as const) {
      const state = getConversationCompactionState({
        tasks: [makeTask({ status })],
        messages: [],
        hasSnapshot: true,
        compacting: false,
      });
      expect(state.disabled).toBe(true);
      expect(state.reason).toContain('任务');
    }

    // Fork history alone without prior compaction is eligible
    expect(
      getConversationCompactionState({
        tasks: [],
        messages: [makeMessage({ id: 'fork-1', role: 'user', kind: 'fork_history' })],
        hasSnapshot: true,
        compacting: false,
      }),
    ).toEqual({ disabled: false, reason: null });

    // Terminal task without prior compaction is eligible
    expect(
      getConversationCompactionState({
        tasks: [makeTask({ status: 'completed' })],
        messages: [],
        hasSnapshot: true,
        compacting: false,
      }),
    ).toEqual({ disabled: false, reason: null });

    // Already compacted and no newer terminal task -> disabled
    expect(
      getConversationCompactionState({
        tasks: [makeTask({ status: 'completed', updatedAt: '2026-12-04T10:01:00Z' })],
        messages: [makeMessage({ createdAt: '2026-12-04T10:02:00Z' })],
        hasSnapshot: true,
        compacting: false,
      }),
    ).toEqual({ disabled: true, reason: '距上次压缩后暂无新的已完成对话' });

    // New terminal task after compaction -> re-enabled
    expect(
      getConversationCompactionState({
        tasks: [
          makeTask({ id: 't1', status: 'completed', updatedAt: '2026-12-04T10:01:00Z' }),
          makeTask({ id: 't2', status: 'blocked', updatedAt: '2026-12-04T10:05:00Z' }),
        ],
        messages: [makeMessage({ createdAt: '2026-12-04T10:02:00Z' })],
        hasSnapshot: true,
        compacting: false,
      }),
    ).toEqual({ disabled: false, reason: null });
  });
});

describe('ConversationCompactionPopover', () => {
  it('disables trigger with explanatory accessible description when history cannot be compacted', () => {
    const { rerender } = render(
      <ConversationCompactionPopover tasks={[]} messages={[]} hasSnapshot compacting={false} onCompact={vi.fn()} />,
    );
    const trigger = screen.getByRole('button', { name: '压缩上下文' });
    expect(trigger).toBeDisabled();
    expect(trigger).toHaveAccessibleDescription('当前暂无可压缩的对话历史');

    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask({ status: 'running' })]}
        messages={[]}
        hasSnapshot
        compacting={false}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '压缩上下文' })).toHaveAccessibleDescription(
      '当前有任务运行、排队或等待确认，完成后可压缩上下文',
    );
  });

  it('guards IME composition, validates 500-char limit, shows spinner while compacting, handles error retry, and notifies on success', async () => {
    const user = userEvent.setup();
    let resolveSecond!: (value: any) => void;
    const onCompact = vi
      .fn()
      .mockRejectedValueOnce(new Error('当前有任务正在执行，请等待任务结束后再压缩。'))
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveSecond = resolve;
          }),
      );

    render(
      <>
        <NotificationViewport />
        <ConversationCompactionPopover
          tasks={[makeTask()]}
          messages={[]}
          hasSnapshot
          compacting={false}
          onCompact={onCompact}
        />
      </>,
    );

    const trigger = screen.getByRole('button', { name: '压缩上下文' });
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('压缩较早对话上下文')).toBeVisible();
    expect(screen.getByText('将当前会话较早历史浓缩为交接摘要供后续任务使用，原对话记录仍保留可查。')).toBeVisible();

    const input = screen.getByPlaceholderText('保留重点（可选），例如：保留接口与架构决策');

    // Too long (> 500 chars) disables submit and shows inline alert
    fireEvent.change(input, { target: { value: '字'.repeat(501) } });
    expect(screen.getByRole('alert')).toHaveTextContent('保留重点最多 500 字');
    expect(screen.getByRole('button', { name: '开始压缩' })).toBeDisabled();

    // IME composing Enter does not submit
    fireEvent.change(input, { target: { value: '保留接口与架构决策' } });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onCompact).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);

    // First attempt fails -> inline error shown & input preserved
    await user.click(screen.getByRole('button', { name: '开始压缩' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('当前有任务正在执行');
    expect(input).toHaveValue('保留接口与架构决策');
    expect(onCompact).toHaveBeenCalledWith('保留接口与架构决策');

    // Second attempt shows spinner & blocks duplicate submits
    await user.click(screen.getByRole('button', { name: '开始压缩' }));
    const busyButton = screen.getByRole('button', { name: '正在压缩…' });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute('aria-busy', 'true');
    expect(busyButton.querySelector('[data-slot="spinner"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
    expect(onCompact).toHaveBeenCalledTimes(2);

    // Resolve -> closes popover and emits gentle toast notification
    await act(async () => {
      resolveSecond({
        id: 'comp-2',
        conversationId: 'conv-1',
        messageId: 'msg-comp-2',
        compactedTurns: 5,
        sourceChars: 14000,
        summaryChars: 700,
        instruction: '保留接口与架构决策',
        summary: '## 交接摘要',
        createdAt: '2026-12-04T10:10:00Z',
        sequence: 9,
      });
    });
    await waitFor(() => expect(screen.queryByText('压缩较早对话上下文')).not.toBeInTheDocument());
    expect(screen.getByText('已压缩较早上下文（涵盖 5 轮）')).toBeVisible();
  });
});

describe('CompactionSummaryDivider', () => {
  it('omits focus line when instruction is absent and toggles summary cleanly', async () => {
    const user = userEvent.setup();
    render(
      <CompactionSummaryDivider
        message={makeMessage({
          compactionMeta: { compactedTurns: 2, sourceChars: 4000, summaryChars: 200, instruction: null },
        })}
      />,
    );

    const trigger = screen.getByRole('button', { name: /已压缩较早上下文（涵盖 2 轮）/ });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByText('保留重点：')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '阶段交接' })).toBeVisible();
    expect(screen.getByText('已完成接口对齐')).toBeVisible();
  });
});
