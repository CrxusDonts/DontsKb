import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DelegatedTaskList } from '../../../../../src/features/personal-agent/messages/delegated-task-list';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  computeAfterStep,
  computeDelegatedBatchDurationMs,
  formatDelegatedLiveActivity,
  resolveDelegatedCancelReason,
  resolveDelegatedDisplayTitle,
  resolveDelegatedFailureReason,
  sanitizeDelegatedSnippet,
} from '../../../../../src/features/personal-agent/messages/delegated-task-meta';
import { TaskRow } from '../../../../../src/features/personal-agent/messages/task-row';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';
import { SubagentInspector } from '../../../../../src/features/personal-agent/workspace/subagents-tab';
import { WorkspacePane } from '../../../../../src/features/personal-agent/workspace/workspace-pane';
import type {
  WorkspaceSelection,
  WorkspaceTab,
  WorkspaceTaskData,
} from '../../../../../src/features/personal-agent/workspace/workspace-types';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const runningChild: AgentDelegatedTask = {
  id: 'child-1',
  role: '知识调研',
  goal: '请先用 read_document 读取《架构演进笔记》全文并抽读参考文档',
  status: 'running',
  currentActivity: 'read_document · 第 2/3 页',
  iterationCount: 4,
  maxIterations: 12,
  toolCallCount: 3,
  traceVersion: 2,
  startedAt: '2026-12-04T10:00:00Z',
};

const failedChild: AgentDelegatedTask = {
  id: 'child-2',
  role: '协议对照',
  goal: '通读《接口设计稿》并对照协议篇 a8',
  status: 'failed',
  errorCode: 'timeout',
  errorMessage: '已保留前 2 份冻结材料，点开查看原因',
  iterationCount: 3,
  maxIterations: 12,
  toolCallCount: 2,
  durationMs: 180_000,
  traceVersion: 4,
};

const succeededChild: AgentDelegatedTask = {
  id: 'child-3',
  role: '读者视角审阅（第02篇）',
  goal: '请先用 read_document 通读第 02 篇全文（注意检查 hasMore 续读）',
  status: 'succeeded',
  summary: '以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》（材料 ID：`88131fac-5918-4...',
  iterationCount: 7,
  maxIterations: 12,
  toolCallCount: 6,
  durationMs: 216_000,
  startedAt: '2026-12-04T10:00:00Z',
  finishedAt: '2026-12-04T10:03:36Z',
  truncated: true,
  fullResultChars: 1680,
  traceVersion: 3,
};

const secondSucceededChild: AgentDelegatedTask = {
  id: 'child-4',
  role: '连载读者复审（第01篇与衔接）',
  goal: '请使用 read_document 精读第 01 篇并比对过渡段',
  status: 'succeeded',
  summary: '以下以**第一次接触 Pi**的视角完成复审。',
  iterationCount: 4,
  maxIterations: 12,
  toolCallCount: 4,
  durationMs: 116_000,
  startedAt: '2026-12-04T10:00:02Z',
  finishedAt: '2026-12-04T10:01:58Z',
  traceVersion: 2,
};

function makeWorkspaceTask(delegatedTasks: AgentDelegatedTask[]): WorkspaceTaskData {
  return {
    taskId: 'task-1',
    goal: '并行审阅第 01 篇博客与协议对照',
    status: 'running',
    outputs: [],
    deliveries: [],
    inputAssets: [],
    materials: [
      {
        id: 'mat-1',
        title: '架构演进笔记',
        documentId: 'doc-1',
        captureId: null,
        revision: 12,
        characters: 12000,
        byteSize: 24000,
      },
    ],
    proposals: [],
    delegatedTasks,
    files: [],
    commands: [],
  };
}

describe('delegated-task-meta sanitization & formatting helpers', () => {
  it('sanitizes markdown syntax, links/images, complete UUIDs, truncated unclosed UUID fragments, and orphan markers', () => {
    expect(
      sanitizeDelegatedSnippet(
        '以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》（材料 ID：`88131fac-5918-4...',
      ),
    ).toBe('以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》');

    expect(
      sanitizeDelegatedSnippet(
        '### **重点结论**：见 [第 01 篇](dontskb-material:88131fac-5918-4b72-9c2a-1234567890ab) 与 ![架构图](https://example.com/a.png)（材料 ID：`88131fac-5918-4b72-9c2a-1234567890ab`）',
      ),
    ).toBe('重点结论：见 第 01 篇 与 架构图');

    expect(
      sanitizeDelegatedSnippet(
        '以下以**第一次接触 Pi**的视角检查 `read_document`、__下划线__、~~删除~~、*斜体*，截断于末尾 **',
      ),
    ).toBe('以下以第一次接触 Pi的视角检查 read_document、下划线、删除、斜体，截断于末尾');

    expect(
      sanitizeDelegatedSnippet(
        '核对 5975f86b-0985-473b-b7b1-63968a9b7c42 （documentId: 5975f86b-0985-473b-b7b1-63968a9b7c42） · ',
      ),
    ).toBe('核对');

    expect(sanitizeDelegatedSnippet('   \n\t  ')).toBeNull();
    expect(sanitizeDelegatedSnippet('（材料 ID：88131fac-5918-4...')).toBeNull();

    // Linear-time guard on long pathological unclosed strings
    const started = performance.now();
    const cleanedLong = sanitizeDelegatedSnippet(`前缀 ${'*'.repeat(4000)}（材料 ID：${'a'.repeat(4000)}`);
    expect(cleanedLong).toBe('前缀');
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('resolves human display title preferring concrete role and stripping leading machine tool prompt when falling back to goal', () => {
    expect(resolveDelegatedDisplayTitle(succeededChild)).toBe('读者视角审阅（第02篇）');
    expect(
      resolveDelegatedDisplayTitle({
        role: null,
        goal: '请先用 read_document 通读第 02 篇全文（材料 ID：`88131fac-5918-4...`',
      }),
    ).toBe('通读第 02 篇全文');
    expect(
      resolveDelegatedDisplayTitle({
        role: '子任务',
        goal: '请调用 search_knowledge 检索历史协议决策',
      }),
    ).toBe('检索历史协议决策');
    expect(
      resolveDelegatedDisplayTitle({
        role: 'SUBAGENT',
        goal: '核对季度预算',
      }),
    ).toBe('核对季度预算');
    expect(resolveDelegatedDisplayTitle({ role: '', goal: '' })).toBe('子任务');
  });

  it('maps internal tool identifiers to friendly Chinese labels in live activity', () => {
    expect(formatDelegatedLiveActivity({ currentActivity: 'read_document · 第 2/3 页', toolCallCount: 3 })).toBe(
      '读取材料 · 第 2/3 页',
    );
    expect(formatDelegatedLiveActivity({ currentActivity: 'search_knowledge: Pi', toolCallCount: 1 })).toBe(
      '搜索知识库：Pi',
    );
    expect(formatDelegatedLiveActivity({ currentActivity: 'tavily_search', toolCallCount: 1 })).toBe('搜索互联网');
    expect(formatDelegatedLiveActivity({ currentActivity: null, toolCallCount: 4 })).toBe('已调用 4 次工具…');
    expect(formatDelegatedLiveActivity({ currentActivity: '', toolCallCount: 0 })).toBe('正在执行…');
  });

  it('computes parallel wall-clock batch duration instead of summing parallel durations', () => {
    expect(computeDelegatedBatchDurationMs([succeededChild, secondSucceededChild])).toBe(216_000);
    expect(
      computeDelegatedBatchDurationMs([
        { status: 'succeeded', durationMs: 216_000 },
        { status: 'succeeded', durationMs: 116_000 },
      ]),
    ).toBe(216_000);
    expect(computeDelegatedBatchDurationMs([])).toBeNull();
  });

  it('resolves readable failure and cancel reasons without duplicating prefixes', () => {
    expect(resolveDelegatedFailureReason(failedChild)).toBe('执行超时 · 已保留前 2 份冻结材料，点开查看原因');
    expect(
      resolveDelegatedFailureReason({
        status: 'failed',
        errorCode: 'timeout',
        errorMessage: '执行超时，已保留 2 份材料',
      }),
    ).toBe('执行超时，已保留 2 份材料');
    expect(
      resolveDelegatedFailureReason({
        status: 'failed',
        errorCode: 'max_iterations',
        maxIterations: 12,
      }),
    ).toBe('达到迭代轮次上限（12 轮）');
    expect(resolveDelegatedCancelReason({ errorCode: 'parent_cancelled', errorMessage: null })).toBe(
      '父任务已停止，此子任务随之结束',
    );
    expect(resolveDelegatedCancelReason({ errorCode: 'cancelled_by_user', errorMessage: null })).toBe('已手动停止');
  });
});

describe('DelegatedTaskList two-state progressive quietness & grouped panel', () => {
  it('defaults all-succeeded batch to 1 borderless quiet line, expands on click to unified Native panel without raw goal/summary or /12 denominator', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <DelegatedTaskList
        taskId="task-done"
        tasks={[succeededChild, secondSucceededChild]}
        onOpenDelegatedTask={onOpen}
      />,
    );

    const region = screen.getByRole('region', { name: '子任务' });
    const trigger = within(region).getByRole('button');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent('2 个子智能体已完成 · 读者视角审阅（第02篇）、连载读者复审（第01篇与衔接）');
    expect(trigger).toHaveTextContent('216s');

    // Collapsed quiet state renders no glass panel, no rows, no raw goal, no raw markdown summary
    expect(container.querySelector('[data-slot="subagent-group-panel"]')).toBeNull();
    expect(screen.queryByText(/read_document/)).not.toBeInTheDocument();
    expect(screen.queryByText(/88131fac/)).not.toBeInTheDocument();

    // Clicking quiet line expands unified Native grouped panel
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveTextContent('2 个子智能体已完成');

    const panel = container.querySelector('[data-slot="subagent-group-panel"]');
    expect(panel).not.toBeNull();
    expect(panel).toHaveClass('kb-glass-panel', 'rounded-kb-tile', 'overflow-hidden', 'py-1');
    expect(container.querySelectorAll('[data-slot="subagent-row"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-slot="subagent-divider"]')).toHaveLength(1);
    expect(container.querySelector('[data-slot="subagent-rail"]')).toBeNull();

    // Succeeded rows are single-line: no /12 denominator, no raw markdown summary, single ChevronRight drill-in
    expect(within(region).getByText('7 轮 ·')).toBeVisible();
    expect(within(region).getByText('216s', { selector: '[data-slot="subagent-row"] *' })).toBeVisible();
    expect(within(region).queryByText(/7\/12/)).not.toBeInTheDocument();
    expect(within(region).queryByText(/88131fac/)).not.toBeInTheDocument();
    expect(within(region).queryByText(/第一次接触 Pi/)).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-slot="subagent-drill-in"]')).toHaveLength(2);

    // Zero nested <button> elements
    for (const button of region.querySelectorAll('button')) {
      expect(button.parentElement?.closest('button')).toBeNull();
    }

    // Clicking a row calls onOpenDelegatedTask
    fireEvent.click(within(region).getByRole('button', { name: /读者视角审阅（第02篇）/ }));
    expect(onOpen).toHaveBeenCalledWith('task-done', 'child-3');
  });

  it('auto-expands all-succeeded batch when activeChildId hits a row, resets manualOpen on taskId/selection/status transitions, and preserves manual collapse during SSE updates', () => {
    const view = render(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[succeededChild, secondSucceededChild]}
        activeChildId={null}
        onOpenDelegatedTask={vi.fn()}
      />,
    );

    const getTrigger = () =>
      within(screen.getByRole('region', { name: '子任务' })).getByRole('button', { name: /子智能体/ });
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'false');

    // User manually opens then closes
    fireEvent.click(getTrigger());
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(getTrigger());
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'false');

    // Selecting a subagent from right pane / Overview Hub transitions hasActiveSelection false -> true and auto-expands
    view.rerender(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[succeededChild, secondSucceededChild]}
        activeChildId="child-4"
        onOpenDelegatedTask={vi.fn()}
      />,
    );
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'true');
    const selectedBtn = within(screen.getByRole('region', { name: '子任务' })).getByRole('button', {
      name: /连载读者复审（第01篇与衔接）/,
    });
    expect(selectedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(selectedBtn.closest('[data-slot="subagent-row"]')).toHaveAttribute('data-selected', 'true');

    // New running child arrives (allSucceeded true -> false) after clearing selection and closing -> auto-expands
    view.rerender(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[succeededChild, secondSucceededChild]}
        activeChildId={null}
        onOpenDelegatedTask={vi.fn()}
      />,
    );
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'false');

    view.rerender(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[runningChild, succeededChild]}
        activeChildId={null}
        onOpenDelegatedTask={vi.fn()}
      />,
    );
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'true');

    // User manually collapses running batch -> SSE currentActivity/traceVersion update MUST NOT fight user
    fireEvent.click(getTrigger());
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'false');
    view.rerender(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[{ ...runningChild, currentActivity: 'read_document · 第 3/3 页', traceVersion: 5 }, succeededChild]}
        activeChildId={null}
        onOpenDelegatedTask={vi.fn()}
      />,
    );
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'false');

    // Switching taskId resets manualOpen -> auto-expands for the new running task
    view.rerender(
      <DelegatedTaskList
        taskId="task-2"
        tasks={[runningChild, succeededChild]}
        activeChildId={null}
        onOpenDelegatedTask={vi.fn()}
      />,
    );
    expect(getTrigger()).toHaveAttribute('aria-expanded', 'true');
  });

  it('auto-expands running/failed/cancelled batch with friendly TextShimmer activity, live timer, readable error reasons, and isolated 单停/重试 pills', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:34Z'));

    const onOpen = vi.fn();
    const onCancel = vi.fn().mockResolvedValue({ ...runningChild, status: 'cancelled' });
    const onRetry = vi.fn();

    const { container } = render(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[
          runningChild,
          failedChild,
          {
            id: 'child-max',
            role: null,
            goal: '请先用 read_document 核对历史预算记录',
            status: 'failed',
            errorCode: 'max_iterations',
            iterationCount: 12,
            maxIterations: 12,
          },
          {
            id: 'child-budget',
            role: '数据复核',
            goal: '核对季度指标',
            status: 'failed',
            errorCode: 'budget_exhausted',
          },
          {
            id: 'child-cancelled',
            role: '历史背景检索',
            goal: '查询历史版本',
            status: 'cancelled',
            errorCode: 'cancelled_by_user',
            durationMs: 18_000,
          },
          succeededChild,
        ]}
        activeChildId="child-1"
        onOpenDelegatedTask={onOpen}
        onCancelDelegatedTask={onCancel}
        onRetryDelegatedTask={onRetry}
      />,
    );

    const region = screen.getByRole('region', { name: '子任务' });
    expect(within(region).getByText(/子智能体 · 1\/6 已完成/)).toBeVisible();
    expect(within(region).queryByText('并行委派')).not.toBeInTheDocument();

    // Running row: role heading, live elapsed 34s, humanized TextShimmer activity (no ↳ arrow), selected aria-pressed
    const runningRowBtn = within(region).getByRole('button', { name: /^知识调研，运行中/ });
    expect(runningRowBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(region).getByText('4/12 轮 ·')).toBeVisible();
    expect(within(region).getByText('34s')).toBeVisible();
    const shimmer = container.querySelector('[data-slot="text-shimmer"]');
    expect(shimmer).toHaveTextContent('读取材料 · 第 2/3 页');
    expect(shimmer?.textContent).not.toContain('↳');

    // Ticks live every second while running
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(within(region).getByText('37s')).toBeVisible();

    // Readable failure / cancel reasons & stripped role fallback
    expect(within(region).getByText('执行超时 · 已保留前 2 份冻结材料，点开查看原因')).toBeVisible();
    expect(within(region).getByText('核对历史预算记录')).toBeVisible();
    expect(within(region).getByText('达到迭代轮次上限（12 轮）')).toBeVisible();
    expect(within(region).getByText('任务执行预算已用尽')).toBeVisible();
    expect(within(region).getByText('已手动停止')).toBeVisible();

    // Zero nested <button> anywhere inside region
    for (const button of region.querySelectorAll('button')) {
      expect(button.parentElement?.closest('button')).toBeNull();
    }

    // Clicking 单停 calls cancel without opening the row
    const stopBtn = within(region).getByRole('button', { name: '停止子任务：知识调研' });
    await act(async () => {
      fireEvent.click(stopBtn);
    });
    expect(onCancel).toHaveBeenCalledWith('task-1', 'child-1');
    expect(onOpen).not.toHaveBeenCalled();

    // Clicking 重试 calls retry without opening the row
    const retryBtn = within(region).getByRole('button', { name: '重试子任务：协议对照' });
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledWith(failedChild);
    expect(onOpen).not.toHaveBeenCalled();

    // Clicking the row opens detail
    fireEvent.click(within(region).getByRole('button', { name: /^协议对照/ }));
    expect(onOpen).toHaveBeenCalledWith('task-1', 'child-2');
  });

  it('always renders expanded static eyebrow panel in mode="details" and omits drill-in chevron when read-only', () => {
    const { container } = render(<DelegatedTaskList taskId="task-done" tasks={[succeededChild]} mode="details" />);
    const region = screen.getByRole('region', { name: '子任务' });
    expect(within(region).getByRole('heading', { name: '1 个子智能体已完成' })).toBeVisible();
    expect(container.querySelector('[data-slot="subagent-group-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="subagent-drill-in"]')).toBeNull();
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });

  it('places [data-slot="subagent-group"] chronologically AFTER [data-slot="chain-of-thought"] and BEFORE Agent 回答 and 复制回答 in TaskRow', () => {
    const fullTask: PersonalTask = {
      id: 'task-order',
      conversationId: 'conv-1',
      goal: '并行审阅两篇长文并给出结论',
      goalRevision: 1,
      status: 'completed',
      modelId: 'gemini-4-neon',
      answer: '已完成两篇长文的交叉复审结论。',
      materials: [],
      proposals: [],
      deliveries: [],
      delegatedTasks: [succeededChild, secondSucceededChild],
      modelRequests: 2,
      toolCalls: 3,
      activeMillis: 24_000,
      historyTurns: 1,
      historyOmitted: 0,
      authorization: 1,
      createdAt: '2026-12-04T10:00:00Z',
      updatedAt: '2026-12-04T10:04:00Z',
    };

    const { container } = render(
      <TaskRow
        task={fullTask}
        busy={false}
        cancel={vi.fn(async () => {})}
        action={vi.fn(async () => 'acknowledged' as const)}
        material={vi.fn()}
        pendingEdit={() => null}
        proposalApi={{} as never}
        approvalScope="scope-order"
        refreshAfterWrite={vi.fn()}
        onOpenDelegatedTask={vi.fn()}
      />,
    );

    const chainOfThought = container.querySelector('[data-slot="chain-of-thought"]');
    const subagentGroup = container.querySelector('[data-slot="subagent-group"]');
    const answer = screen.getByLabelText('Agent 回答');
    const copyAnswer = screen.getByRole('button', { name: '复制回答' });

    expect(chainOfThought).not.toBeNull();
    expect(subagentGroup).not.toBeNull();
    expect(chainOfThought!.compareDocumentPosition(subagentGroup!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(subagentGroup!.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(subagentGroup!.compareDocumentPosition(copyAnswer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('On-demand SubagentInspector, incremental afterStep, abort, and WorkspacePane integration', () => {
  it('never fetches delegated detail when subagents tab is inactive, fetches on demand when opened, increments afterStep on traceVersion changes, and aborts on close/switch', async () => {
    const signals: AbortSignal[] = [];
    const readDetail = vi.fn(
      async (
        taskId: string,
        childId: string,
        afterStep?: number,
        signal?: AbortSignal,
      ): Promise<AgentDelegatedTaskDetail> => {
        if (signal) signals.push(signal);
        if (childId === 'child-1' && !afterStep) {
          return {
            task: runningChild,
            context: '项目架构背景说明共 1840 字。',
            steps: [
              {
                id: 's1',
                stepNo: 1,
                kind: 'thinking',
                status: 'completed',
                title: '思考摘要',
                detailSummary: '先分页读取架构演进笔记。',
                durationMs: 4000,
                startedAt: '2026-12-04T10:00:01Z',
                finishedAt: '2026-12-04T10:00:05Z',
              },
              {
                id: 's2',
                stepNo: 2,
                kind: 'tool_call',
                status: 'completed',
                title: 'read_document',
                detailSummary: '架构演进笔记 · 第 1 页 (12,000 字)',
                inputJson: '{"documentId":"doc-1","offset":0}',
                outputPreview: '第一页内容摘要',
                materialId: 'mat-1',
                durationMs: 400,
                startedAt: '2026-12-04T10:00:06Z',
                finishedAt: '2026-12-04T10:00:06Z',
              },
            ],
            materials: [
              {
                id: 'mat-1',
                title: '架构演进笔记',
                documentId: 'doc-1',
                revision: 12,
                characters: 12000,
              },
            ],
          };
        }
        if (childId === 'child-1' && afterStep === 2) {
          return {
            task: { ...runningChild, traceVersion: 3, currentActivity: 'read_document · 第 3/3 页' },
            steps: [
              {
                id: 's3',
                stepNo: 3,
                kind: 'tool_call',
                status: 'completed',
                title: 'read_document',
                detailSummary: '架构演进笔记 · 第 2 页 (12,000 字)',
                durationMs: 300,
                startedAt: '2026-12-04T10:00:07Z',
                finishedAt: '2026-12-04T10:00:07Z',
              },
            ],
            materials: [],
          };
        }
        // Keep child-2 pending so we can verify abort on unmount/switch
        return new Promise<AgentDelegatedTaskDetail>(() => {});
      },
    );

    const readMaterial = vi.fn(async () => ({
      material: {
        id: 'mat-1',
        title: '架构演进笔记',
        documentId: 'doc-1',
        captureId: null,
        externalSource: null,
        revision: 12,
        characters: 12000,
        byteSize: 24000,
        sha256: 'abc',
        readCharacters: 100,
      },
      offset: 0,
      text: '这是架构演进笔记的冻结原文内容。',
    }));

    function Harness({ childOne }: { childOne: AgentDelegatedTask }) {
      const [tab, setTab] = useState<WorkspaceTab>('files');
      const [selection, setSelection] = useState<WorkspaceSelection | null>(null);
      const task = makeWorkspaceTask([childOne, failedChild]);
      return (
        <WorkspacePane
          tasks={[task]}
          selectedTaskId={task.taskId}
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={selection}
          onSelectItem={setSelection}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
          readMaterial={readMaterial}
          readDelegatedTaskDetail={readDetail}
        />
      );
    }

    const view = render(<Harness childOne={runningChild} />);

    // While on Files tab, detail endpoint MUST NOT be called even if traceVersion bumps!
    expect(readDetail).not.toHaveBeenCalled();
    view.rerender(<Harness childOne={{ ...runningChild, traceVersion: 5 }} />);
    expect(readDetail).not.toHaveBeenCalled();

    // Switch back to initial version and open 子任务 (2) tab
    view.rerender(<Harness childOne={runningChild} />);
    const subagentsTab = screen.getByRole('tab', { name: /子任务 \(2\)/ });
    fireEvent.mouseDown(subagentsTab);
    fireEvent.click(subagentsTab);

    await waitFor(() => expect(readDetail).toHaveBeenCalledTimes(1));
    expect(readDetail).toHaveBeenLastCalledWith('task-1', 'child-1', undefined, expect.any(AbortSignal));
    expect(await screen.findByText(/read_document · 架构演进笔记 · 第 1 页/)).toBeVisible();

    // Role is promoted to primary heading and full goal sits in 委派指令 secondary block
    expect(screen.getByRole('heading', { name: '知识调研' })).toBeVisible();
    const goalLabel = screen.getByText('委派指令');
    expect(goalLabel).toBeVisible();
    expect(goalLabel.parentElement).toHaveTextContent(runningChild.goal);

    // Context is collapsed by default and opens on click
    const ctxBtn = screen.getByRole('button', { name: /传入背景（context · 17 字）/ });
    expect(ctxBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(ctxBtn);
    expect(screen.getByText('项目架构背景说明共 1840 字。')).toBeVisible();

    // Re-rendering with same traceVersion does NOT trigger another fetch
    view.rerender(<Harness childOne={{ ...runningChild }} />);
    expect(readDetail).toHaveBeenCalledTimes(1);

    // Bumping traceVersion triggers incremental ?afterStep=2 and merges step 3
    view.rerender(<Harness childOne={{ ...runningChild, traceVersion: 3 }} />);
    await waitFor(() => expect(readDetail).toHaveBeenCalledTimes(2));
    expect(readDetail).toHaveBeenLastCalledWith('task-1', 'child-1', 2, expect.any(AbortSignal));
    expect(await screen.findByText(/read_document · 架构演进笔记 · 第 2 页/)).toBeVisible();
    // Step 1 & Step 2 remain preserved after incremental merge
    expect(screen.getByText(/read_document · 架构演进笔记 · 第 1 页/)).toBeVisible();

    // Clicking frozen material chip switches to Files tab and previews material
    const materialChip = screen.getByRole('button', { name: /架构演进笔记\s*r12/ });
    fireEvent.click(materialChip);
    expect(await screen.findByText('这是架构演进笔记的冻结原文内容。')).toBeVisible();

    // Switch back to subagents and select sibling child-2 (in-flight request), then unmount -> signal aborted
    fireEvent.mouseDown(screen.getByRole('tab', { name: /子任务 \(2\)/ }));
    fireEvent.click(screen.getByRole('tab', { name: /子任务 \(2\)/ }));
    const siblingTab = within(screen.getByRole('tablist', { name: '同批子任务' })).getByRole('tab', {
      name: /2\s*协议对照/,
    });
    fireEvent.click(siblingTab);
    await waitFor(() =>
      expect(readDetail).toHaveBeenCalledWith('task-1', 'child-2', undefined, expect.any(AbortSignal)),
    );
    const childTwoSignal = signals.at(-1)!;
    expect(childTwoSignal.aborted).toBe(false);

    view.unmount();
    expect(childTwoSignal.aborted).toBe(true);
  });

  it('computes afterStep before running steps so in-progress step updates are never missed', () => {
    expect(
      computeAfterStep([
        { id: '1', stepNo: 1, kind: 'tool_call', status: 'completed', title: 'a', startedAt: '2026-12-04T00:00:00Z' },
        { id: '2', stepNo: 2, kind: 'tool_call', status: 'completed', title: 'b', startedAt: '2026-12-04T00:00:01Z' },
      ]),
    ).toBe(2);
    expect(
      computeAfterStep([
        { id: '1', stepNo: 1, kind: 'tool_call', status: 'completed', title: 'a', startedAt: '2026-12-04T00:00:00Z' },
        { id: '2', stepNo: 2, kind: 'tool_call', status: 'running', title: 'b', startedAt: '2026-12-04T00:00:01Z' },
      ]),
    ).toBe(1);
  });

  it('renders warm error diagnostic banner, collapsible errorDiagnostic, auto-opened failed step, and prefill callbacks', async () => {
    const onPrefill = vi.fn();
    const readDetail = vi.fn(
      async (): Promise<AgentDelegatedTaskDetail> => ({
        task: failedChild,
        errorDiagnostic: 'errorCode=timeout modelWaitMs=142400',
        steps: [
          {
            id: 'e1',
            stepNo: 1,
            kind: 'error',
            status: 'failed',
            title: '模型生成阶段超时',
            detailSummary: '已安全中止该子任务，其余并行子任务未受影响。',
            durationMs: 142_400,
            startedAt: '2026-12-04T10:00:00Z',
          },
        ],
        materials: [{ id: 'mat-2', title: '接口设计稿', revision: 9, characters: 5000 }],
      }),
    );

    render(
      <SubagentInspector taskId="task-1" task={failedChild} readDetail={readDetail} onPrefillPrompt={onPrefill} />,
    );

    expect(screen.getByRole('heading', { name: '协议对照' })).toBeVisible();
    expect(screen.getByText('委派指令')).toBeVisible();
    expect(await screen.findByText('执行超时（达到 180 秒上限）')).toBeVisible();
    expect(screen.getByText(/前期读取的 1 份材料已冻结保留/)).toBeVisible();
    expect(screen.getByText('已安全中止该子任务，其余并行子任务未受影响。')).toBeVisible();

    const diagTrigger = screen.getByRole('button', { name: /技术诊断/ });
    expect(diagTrigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(diagTrigger);
    expect(screen.getByText('errorCode=timeout modelWaitMs=142400')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '带此目标重新委派' }));
    expect(onPrefill).toHaveBeenCalledWith(expect.stringContaining('协议对照'), 'retry');

    fireEvent.click(screen.getByRole('button', { name: '调整要求后重跑' }));
    expect(onPrefill).toHaveBeenCalledWith(expect.stringContaining('调整'), 'adjust');
  });

  it('collapses trace by default on completed task with full Markdown output, shows truncation notice, and supports follow-up', async () => {
    const onPrefill = vi.fn();
    const readDetail = vi.fn(
      async (): Promise<AgentDelegatedTaskDetail> => ({
        task: succeededChild,
        fullOutput: '## 审阅结论：结构扎实\n\n1. 开篇动机偏抽象。\n2. 并发锁冲突缺少反例。',
        outputTruncated: true,
        fullResultRef: 'res-abc123',
        steps: [
          {
            id: 's1',
            stepNo: 1,
            kind: 'tool_call',
            status: 'completed',
            title: 'read_document',
            detailSummary: '第 01 篇博客草稿',
            durationMs: 320,
            startedAt: '2026-12-04T10:00:00Z',
          },
        ],
        materials: [],
      }),
    );

    render(
      <SubagentInspector taskId="task-1" task={succeededChild} readDetail={readDetail} onPrefillPrompt={onPrefill} />,
    );

    expect(screen.getByRole('heading', { name: '读者视角审阅（第02篇）' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: '审阅结论：结构扎实' })).toBeVisible();
    expect(screen.getByText(/引用 res-abc123/)).toBeVisible();

    // Execution trace is collapsed by default when completed with output
    const traceToggle = screen.getByRole('button', { name: '查看执行轨迹（1 步）' });
    expect(traceToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(traceToggle);
    expect(await screen.findByText(/read_document · 第 01 篇博客草稿/)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '基于此结果追问' }));
    expect(onPrefill).toHaveBeenCalledWith(expect.stringContaining('读者视角审阅（第02篇）'), 'followup');
  });
});
