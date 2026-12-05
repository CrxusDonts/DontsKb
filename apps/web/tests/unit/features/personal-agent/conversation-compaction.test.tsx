import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConversationCompactionPopover,
  type ConversationContextUsage,
  getConversationCompactionState,
} from '../../../../src/features/personal-agent/conversation/conversation-compaction-popover';
import {
  ContextMeter,
  formatTokenCount,
} from '../../../../src/features/personal-agent/cuelark/context-meter';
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

function makeContextUsage(overrides: Partial<ConversationContextUsage> = {}): ConversationContextUsage {
  return {
    usedTokens: 24_000,
    meterMaxTokens: 100_000,
    hardWindowTokens: 128_000,
    triggerTokens: 80_000,
    reservedOutputTokens: 8_000,
    windowSource: 'configured',
    estimationMode: 'exact',
    modelName: 'gpt-5',
    historyTurns: 4,
    historyOmitted: 0,
    compactableTurns: 4,
    canCompact: true,
    compactDisabledReason: null,
    breakdown: {
      systemAndTools: 6_000,
      compactionSummary: 2_000,
      history: 12_000,
      workingSet: 3_000,
      currentTask: 1_000,
    },
    lastCompaction: null,
    ...overrides,
  };
}

describe('ContextMeter', () => {
  it('formats token counts and applies normal, warning (>70%), and danger (>90%) ring colors', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(850)).toBe('850');
    expect(formatTokenCount(2_800)).toBe('2.8k');
    expect(formatTokenCount(4_500)).toBe('4.5k');
    expect(formatTokenCount(24_400)).toBe('24k');
    expect(formatTokenCount(1_000_000)).toBe('1M');
    expect(formatTokenCount(1_250_000)).toBe('1.3M');

    const { rerender } = render(<ContextMeter used={24_000} max={100_000} />);
    const normalBtn = screen.getByRole('button', { name: '上下文占用 24%' });
    expect(normalBtn).toHaveAttribute('data-slot', 'context-meter');
    expect(normalBtn).toHaveAttribute('data-tone', 'normal');
    expect(normalBtn.querySelector('[data-part="ring-progress"]')).toHaveAttribute('stroke', 'var(--foreground)');

    rerender(<ContextMeter used={75_000} max={100_000} />);
    const warnBtn = screen.getByRole('button', { name: '上下文占用 75%' });
    expect(warnBtn).toHaveAttribute('data-tone', 'warning');
    expect(warnBtn.querySelector('[data-part="ring-progress"]')).toHaveAttribute('stroke', 'var(--warning)');

    rerender(<ContextMeter used={95_000} max={100_000} />);
    const dangerBtn = screen.getByRole('button', { name: '上下文占用 95%' });
    expect(dangerBtn).toHaveAttribute('data-tone', 'danger');
    expect(dangerBtn.querySelector('[data-part="ring-progress"]')).toHaveAttribute('stroke', 'var(--destructive)');
  });
});

describe('ConversationCompactionPopover', () => {
  it('keeps the unified ContextMeter trigger interactive and shows disabled compaction reason + session usage inside popover', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ConversationCompactionPopover tasks={[]} messages={[]} hasSnapshot compacting={false} onCompact={vi.fn()} />,
    );
    const trigger = screen.getByRole('button', { name: '上下文占用 0%' });
    expect(trigger).toBeEnabled();
    await user.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('当前暂无可压缩的对话历史');
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();
    expect(screen.getByText('模型请求 0 次')).toBeVisible();
    expect(screen.getByText('0 次任务')).toBeVisible();

    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask({ status: 'running', modelRequests: 2, toolCalls: 4, activeMillis: 65_000 })]}
        messages={[]}
        hasSnapshot
        compacting={false}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('当前有任务运行、排队或等待确认，完成后可压缩上下文');
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();
    expect(screen.getByText('模型请求 2 次')).toBeVisible();
    expect(screen.getByText('工具调用 4 次')).toBeVisible();
    expect(screen.getByText('用时 01:05')).toBeVisible();
    expect(screen.getByText('1 次任务')).toBeVisible();
  });

  it('displays exact/estimated badge, window policy subtitles, breakdown, historyOmitted amber warning, lastCompaction, and respects server-authoritative canCompact', async () => {
    const user = userEvent.setup();
    const usage = makeContextUsage({
      usedTokens: 78_000,
      meterMaxTokens: 100_000,
      hardWindowTokens: 128_000,
      triggerTokens: 80_000,
      windowSource: 'configured',
      estimationMode: 'exact',
      historyTurns: 8,
      historyOmitted: 3,
      canCompact: false,
      compactDisabledReason: '服务端限制：等待本轮摘要落盘',
      lastCompaction: {
        compactedAt: '2026-12-04T10:02:00Z',
        compactedTurns: 6,
        sourceChars: 18_000,
        summaryChars: 900,
        savedTokensEstimate: 4_500,
      },
    });
    const { rerender } = render(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={usage}
        onCompact={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: '上下文占用 78%' });
    expect(trigger).toHaveAttribute('data-tone', 'warning');
    await user.click(trigger);

    expect(screen.getByText('上下文窗口')).toBeVisible();
    expect(screen.getByText('实测')).toBeVisible();
    expect(screen.getByText('78k / 100k')).toBeVisible();
    expect(screen.getByText('已配窗口 128k · 约 80k 自动压缩')).toBeVisible();
    expect(screen.getByText('系统与工具')).toBeVisible();
    expect(screen.getByText('压缩摘要')).toBeVisible();
    expect(screen.getByText('(8 轮)')).toBeVisible();
    expect(screen.getByText('工作集')).toBeVisible();
    expect(screen.getByText('当前任务')).toBeVisible();
    expect(screen.getByText('已有 3 轮较早对话超出原文窗口，建议压缩保留要点')).toBeVisible();
    expect(screen.getByText('上次压缩：涵盖 6 轮 · 释放约 4.5k tokens')).toBeVisible();
    // Server-authoritative canCompact=false overrides local fallback (which would allow compacting)
    expect(screen.getByText('服务端限制：等待本轮摘要落盘')).toBeVisible();
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();

    // Soft-cap inferred window + estimated badge
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          usedTokens: 92_000,
          meterMaxTokens: 100_000,
          hardWindowTokens: 200_000,
          triggerTokens: 90_000,
          windowSource: 'inferred',
          estimationMode: 'estimated',
          canCompact: true,
        })}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: '上下文占用 92%' })).toHaveAttribute('data-tone', 'danger');
    expect(screen.getByText('估算')).toBeVisible();
    expect(screen.getByText('模型窗口 200k · 约 90k 自动压缩')).toBeVisible();
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeEnabled();

    // Honest 1M window where meterMaxTokens === hardWindowTokens and triggerTokens < hardWindowTokens
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          usedTokens: 2_800,
          meterMaxTokens: 1_000_000,
          hardWindowTokens: 1_000_000,
          triggerTokens: 160_000,
          windowSource: 'inferred',
        })}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByText('2.8k / 1M')).toBeVisible();
    expect(screen.getByText('模型窗口 1M · 约 160k 自动压缩')).toBeVisible();

    // Inferred window where triggerTokens equals hardWindowTokens
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          usedTokens: 10_000,
          meterMaxTokens: 128_000,
          hardWindowTokens: 128_000,
          triggerTokens: 128_000,
          windowSource: 'inferred',
        })}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByText('模型窗口 128k')).toBeVisible();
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
          contextUsage={makeContextUsage({ usedTokens: 40_000, meterMaxTokens: 100_000 })}
          onCompact={onCompact}
        />
      </>,
    );

    const trigger = screen.getByRole('button', { name: '上下文占用 40%' });
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('上下文窗口')).toBeVisible();

    const input = screen.getByPlaceholderText('保留重点（可选），例如：保留接口与架构决策');

    // Too long (> 500 chars) disables submit and shows inline alert
    fireEvent.change(input, { target: { value: '字'.repeat(501) } });
    expect(screen.getByRole('alert')).toHaveTextContent('保留重点最多 500 字');
    expect(screen.getByRole('button', { name: '压缩上下文' })).toBeDisabled();

    // IME composing Enter does not submit
    fireEvent.change(input, { target: { value: '保留接口与架构决策' } });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onCompact).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);

    // First attempt fails -> inline error shown & input preserved
    await user.click(screen.getByRole('button', { name: '压缩上下文' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('当前有任务正在执行');
    expect(input).toHaveValue('保留接口与架构决策');
    expect(onCompact).toHaveBeenCalledWith('保留接口与架构决策');

    // Second attempt shows spinner & blocks duplicate submits
    await user.click(screen.getByRole('button', { name: '压缩上下文' }));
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
    await waitFor(() => expect(screen.queryByText('上下文窗口')).not.toBeInTheDocument());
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
