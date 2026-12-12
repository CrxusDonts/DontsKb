import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConversationCompactionPopover,
  type ConversationContextUsage,
  getConversationCompactionState,
} from '../../../../src/features/personal-agent/conversation/conversation-compaction-popover';
import { ContextMeter, formatTokenCount } from '../../../../src/features/personal-agent/cuelark/context-meter';
import { CompactionSummaryDivider } from '../../../../src/features/personal-agent/messages/compaction-summary-divider';
import type { ConversationMessage, PersonalTask } from '../../../../src/features/personal-agent/runtime/task-stream';
import { clearNotifications } from '../../../../src/ui/notifications';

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

  it('adds smooth reduced-motion-safe ring transitions and renders active autoCompacting / manual compacting states', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ContextMeter used={84_000} max={100_000} autoCompacting />);

    const autoBtn = screen.getByRole('button', { name: /正在自动压缩上下文…/ });
    expect(autoBtn).toHaveAttribute('data-compacting', 'auto');
    expect(autoBtn).toHaveAttribute('title', '正在自动压缩上下文…');

    const svg = autoBtn.querySelector('svg');
    expect(svg).toHaveAttribute('data-compacting', 'true');
    expect(svg?.getAttribute('class')).toContain('motion-safe:animate-spin');
    expect(svg?.getAttribute('class')).toContain('motion-reduce:animate-none');

    const ring = autoBtn.querySelector('[data-part="ring-progress"]');
    expect(ring?.getAttribute('class')).toContain('transition-[stroke-dashoffset,stroke]');
    expect(ring?.getAttribute('class')).toContain('duration-(--kb-dur-overlay)');
    expect(ring?.getAttribute('class')).toContain('ease-cue');
    expect(ring?.getAttribute('class')).toContain('motion-reduce:transition-none');
    expect(ring).toHaveAttribute('stroke', 'var(--signal, var(--kb-amber))');

    await user.click(autoBtn);
    expect(screen.getByText('正在自动压缩上下文…')).toBeVisible();

    rerender(<ContextMeter used={42_000} max={100_000} compacting />);
    const manualBtn = screen.getByRole('button', { name: /正在压缩上下文…/ });
    expect(manualBtn).toHaveAttribute('data-compacting', 'manual');
    expect(manualBtn).toHaveAttribute('title', '正在压缩上下文…');
    expect(screen.getByText('正在压缩上下文…')).toBeVisible();
  });
});

describe('ConversationCompactionPopover', () => {
  it('renders a lean read-only telemetry popover (no form or yellow submit button) with disabled compaction reason and session usage', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ConversationCompactionPopover
        tasks={[]}
        messages={[]}
        hasSnapshot
        compacting={false}
        onCompact={vi.fn()}
        onPrefillCompact={vi.fn()}
      />,
    );
    const trigger = screen.getByRole('button', { name: '上下文占用 0%' });
    expect(trigger).toBeEnabled();
    await user.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('当前暂无可压缩的对话历史');
    expect(screen.queryByRole('button', { name: '压缩上下文' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('保留重点（可选）')).not.toBeInTheDocument();
    expect(screen.getByText('模型请求 0 次')).toBeVisible();
    expect(screen.getByText('0 次任务')).toBeVisible();

    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask({ status: 'running', modelRequests: 2, toolCalls: 4, activeMillis: 65_000 })]}
        messages={[]}
        hasSnapshot
        compacting={false}
        onCompact={vi.fn()}
        onPrefillCompact={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('当前有任务运行、排队或等待确认，完成后可压缩上下文');
    expect(screen.queryByRole('button', { name: /输入 \/compact/ })).not.toBeInTheDocument();
    expect(screen.getByText('模型请求 2 次')).toBeVisible();
    expect(screen.getByText('工具调用 4 次')).toBeVisible();
    expect(screen.getByText('用时 01:05')).toBeVisible();
    expect(screen.getByText('1 次任务')).toBeVisible();
  });

  it('displays single-column breakdown, modelName subtitle, exact/estimated badge, warnings, and ghost /compact prefill action', async () => {
    const user = userEvent.setup();
    const onPrefillCompact = vi.fn();
    const usage = makeContextUsage({
      usedTokens: 78_000,
      meterMaxTokens: 100_000,
      hardWindowTokens: 128_000,
      triggerTokens: 80_000,
      windowSource: 'configured',
      estimationMode: 'exact',
      modelName: 'gpt-5',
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
        onPrefillCompact={onPrefillCompact}
      />,
    );

    const trigger = screen.getByRole('button', { name: '上下文占用 78%' });
    expect(trigger).toHaveAttribute('data-tone', 'warning');
    await user.click(trigger);

    expect(screen.getByText('上下文窗口')).toBeVisible();
    expect(screen.getByText('实测')).toBeVisible();
    expect(screen.getByText('78k / 100k')).toBeVisible();
    expect(screen.getByText('已配窗口 128k · 约 80k 自动压缩 · gpt-5')).toBeVisible();
    const breakdown = document.querySelector('[data-slot="context-meter-breakdown"]');
    expect(breakdown?.className).toContain('grid-cols-1');
    expect(breakdown?.className).not.toContain('grid-cols-2');
    expect(screen.getByText('系统与工具')).toBeVisible();
    expect(screen.getByText('压缩摘要')).toBeVisible();
    expect(screen.getByText('(8 轮)')).toBeVisible();
    expect(screen.getByText('工作集')).toBeVisible();
    expect(screen.getByText('当前任务')).toBeVisible();
    expect(screen.getByText('已有 3 轮较早对话超出原文窗口，建议 /compact 保留要点')).toBeVisible();
    expect(screen.getByText('上次压缩：涵盖 6 轮 · 释放约 4.5k tokens')).toBeVisible();
    // Server-authoritative canCompact=false overrides local fallback
    expect(screen.getByText('服务端限制：等待本轮摘要落盘')).toBeVisible();
    expect(screen.queryByRole('button', { name: /输入 \/compact/ })).not.toBeInTheDocument();

    // Soft-cap inferred window + estimated badge + enabled ghost /compact action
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
          modelName: 'gemini-4-neon',
          canCompact: true,
        })}
        onCompact={vi.fn()}
        onPrefillCompact={onPrefillCompact}
      />,
    );
    expect(screen.getByRole('button', { name: '上下文占用 92%' })).toHaveAttribute('data-tone', 'danger');
    expect(screen.getByText('估算')).toBeVisible();
    expect(screen.getByText('模型窗口 200k · 约 90k 自动压缩 · gemini-4-neon')).toBeVisible();
    expect(screen.queryByLabelText('保留重点（可选）')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '压缩上下文' })).not.toBeInTheDocument();

    const ghostBtn = screen.getByRole('button', { name: '输入 /compact 压缩较早上下文' });
    await user.click(ghostBtn);
    expect(onPrefillCompact).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText('上下文窗口')).not.toBeInTheDocument());

    // Honest 1M window where triggerTokens equals hardWindowTokens omits auto-compact clause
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
          modelName: null,
        })}
        onCompact={vi.fn()}
        onPrefillCompact={onPrefillCompact}
      />,
    );
    await user.click(screen.getByRole('button', { name: '上下文占用 8%' }));
    expect(screen.getByText('模型窗口 128k')).toBeVisible();
  });

  it('renders honest 3-state promptCache telemetry (omitted, hit with >=50% green / <50% neutral, and quiet 0% miss)', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({ promptCache: null })}
        onCompact={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: '上下文占用 24%' }));
    // State 1: null -> omitted
    expect(screen.queryByText('缓存命中率')).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="prompt-cache-usage"]')).toBeNull();

    // State 1b: inputTokens <= 0 -> omitted
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          promptCache: { inputTokens: 0, cachedTokens: 0, settledRequests: 1 },
        })}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.queryByText('缓存命中率')).not.toBeInTheDocument();

    // State 2a: cachedTokens > 0 with >= 50% -> green hit rate + bar + latest rate
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          promptCache: {
            inputTokens: 528_000,
            cachedTokens: 412_000,
            settledRequests: 6,
            latestInputTokens: 100_000,
            latestCachedTokens: 84_000,
          },
        })}
        onCompact={vi.fn()}
      />,
    );
    const hitBlock = document.querySelector('[data-slot="prompt-cache-usage"]');
    expect(hitBlock).toHaveAttribute('data-state', 'hit');
    const pctEl = screen.getByText('78%');
    expect(pctEl.className).toContain('text-kb-success');
    const cacheBar = document.querySelector('[data-part="cache-bar-fill"]');
    expect(cacheBar).toHaveClass('bg-kb-success', 'motion-safe:transition-transform');
    expect(cacheBar).toHaveStyle({ transform: 'scaleX(0.78)' });
    expect(screen.getByText('本会话已命中 412k / 528k 输入 · 最近 84%')).toBeVisible();

    // State 2b: cachedTokens > 0 with 1%-49% -> neutral ink, not green
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          promptCache: {
            inputTokens: 100_000,
            cachedTokens: 25_000,
            settledRequests: 1,
          },
        })}
        onCompact={vi.fn()}
      />,
    );
    const lowPctEl = screen.getByText('25%');
    expect(lowPctEl.className).toContain('text-kb-ink');
    expect(lowPctEl.className).not.toContain('text-kb-success');
    expect(screen.getByText('本会话已命中 25k / 100k 输入')).toBeVisible();

    // State 3: cachedTokens === 0 && settledRequests >= 1 -> quiet neutral 0% miss, no bar, no red/warning
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({
          promptCache: {
            inputTokens: 12_400,
            cachedTokens: 0,
            settledRequests: 2,
          },
        })}
        onCompact={vi.fn()}
      />,
    );
    const missBlock = document.querySelector('[data-slot="prompt-cache-usage"]');
    expect(missBlock).toHaveAttribute('data-state', 'miss');
    const missLabel = screen.getByText('0% · 未命中');
    expect(missLabel.className).toContain('text-kb-ink-2');
    expect(missLabel.className).not.toContain('danger');
    expect(missLabel.className).not.toContain('warning');
    expect(document.querySelector('[data-slot="prompt-cache-bar"]')).toBeNull();
    expect(screen.getByText('本会话已统计 12k 输入 · 尚无缓存命中')).toBeVisible();

    // Compacting spinner inside popover footer
    rerender(
      <ConversationCompactionPopover
        tasks={[makeTask()]}
        messages={[]}
        hasSnapshot
        compacting
        contextUsage={makeContextUsage()}
        onCompact={vi.fn()}
        onPrefillCompact={vi.fn()}
      />,
    );
    expect(screen.getByText('正在压缩较早上下文…')).toBeVisible();
  });

  it('links active task autoCompacting to ContextMeter and popover footer without breaking manual /compact disabling', async () => {
    const user = userEvent.setup();
    render(
      <ConversationCompactionPopover
        tasks={[makeTask({ status: 'running', currentAction: 'context_compaction' })]}
        messages={[]}
        hasSnapshot
        compacting={false}
        contextUsage={makeContextUsage({ usedTokens: 82_000, meterMaxTokens: 100_000, canCompact: false })}
        onCompact={vi.fn()}
        onPrefillCompact={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: /正在自动压缩上下文…/ });
    expect(trigger).toHaveAttribute('data-compacting', 'auto');
    expect(trigger).toHaveAttribute('title', '正在自动压缩上下文…');

    await user.click(trigger);
    expect(screen.getByText('正在自动压缩上下文…')).toBeVisible();
    expect(screen.queryByRole('button', { name: /输入 \/compact/ })).not.toBeInTheDocument();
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
