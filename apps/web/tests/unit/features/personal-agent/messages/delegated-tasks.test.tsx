import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DelegatedTaskList } from '../../../../../src/features/personal-agent/messages/delegated-task-list';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  computeAfterStep,
} from '../../../../../src/features/personal-agent/messages/delegated-task-meta';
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
  goal: '读取《架构演进笔记》全文并抽读参考文档',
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
  role: '内容审阅',
  goal: '以 8 年一线工程视角严格审阅第 01 篇博客',
  status: 'succeeded',
  summary: '输出 6 条审阅建议，点击右侧查看全文',
  iterationCount: 1,
  maxIterations: 12,
  toolCallCount: 1,
  durationMs: 26_000,
  truncated: true,
  fullResultChars: 1680,
  traceVersion: 3,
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

describe('DelegatedTaskList compact cards', () => {
  it('renders compact role, status, live elapsed timer, error short labels, and isolates cancel/retry actions from card open', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:34Z'));

    const onOpen = vi.fn();
    const onCancel = vi.fn().mockResolvedValue({ ...runningChild, status: 'cancelled' });
    const onRetry = vi.fn();

    render(
      <DelegatedTaskList
        taskId="task-1"
        tasks={[
          runningChild,
          failedChild,
          {
            id: 'child-max',
            role: null,
            goal: '核对历史预算记录',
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
          succeededChild,
        ]}
        activeChildId="child-1"
        onOpenDelegatedTask={onOpen}
        onCancelDelegatedTask={onCancel}
        onRetryDelegatedTask={onRetry}
      />,
    );

    const region = screen.getByRole('region', { name: '子任务' });
    expect(within(region).getByText('子任务 · 5 项')).toBeVisible();
    expect(within(region).getByText('并行执行中')).toBeVisible();

    // Running card: role, live elapsed 34s, activity line, selected aria-pressed
    const runningCardBtn = within(region).getByRole('button', { name: /^知识调研.*读取《架构演进笔记》全文并抽读参考文档/ });
    expect(runningCardBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(region).getByText('4/12 轮 · 34s')).toBeVisible();
    expect(within(region).getByText('↳ read_document · 第 2/3 页')).toBeVisible();

    // Ticks live every second while running
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(within(region).getByText('4/12 轮 · 37s')).toBeVisible();

    // Error code short badges
    expect(within(region).getByText('超时')).toBeVisible();
    expect(within(region).getByText('轮次上限')).toBeVisible();
    expect(within(region).getByText('预算不足')).toBeVisible();

    // Clicking 单停 calls cancel without opening the card
    const stopBtn = within(region).getByRole('button', { name: /停止子任务：读取《架构演进笔记》/ });
    await act(async () => {
      fireEvent.click(stopBtn);
    });
    expect(onCancel).toHaveBeenCalledWith('task-1', 'child-1');
    expect(onOpen).not.toHaveBeenCalled();

    // Clicking 重试 calls retry without opening the card
    const retryBtn = within(region).getByRole('button', { name: /重试子任务：通读《接口设计稿》/ });
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledWith(failedChild);
    expect(onOpen).not.toHaveBeenCalled();

    // Clicking the card opens detail
    fireEvent.click(within(region).getByRole('button', { name: /^协议对照.*通读《接口设计稿》/ }));
    expect(onOpen).toHaveBeenCalledWith('task-1', 'child-2');
  });
});

describe('On-demand SubagentInspector, incremental afterStep, abort, and WorkspacePane integration', () => {
  it('never fetches delegated detail when subagents tab is inactive, fetches on demand when opened, increments afterStep on traceVersion changes, and aborts on close/switch', async () => {
    const signals: AbortSignal[] = [];
    const readDetail = vi.fn(
      async (taskId: string, childId: string, afterStep?: number, signal?: AbortSignal): Promise<AgentDelegatedTaskDetail> => {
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
    await waitFor(() => expect(readDetail).toHaveBeenCalledWith('task-1', 'child-2', undefined, expect.any(AbortSignal)));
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
    const readDetail = vi.fn(async (): Promise<AgentDelegatedTaskDetail> => ({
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
    }));

    render(
      <SubagentInspector
        taskId="task-1"
        task={failedChild}
        readDetail={readDetail}
        onPrefillPrompt={onPrefill}
      />,
    );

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
    const readDetail = vi.fn(async (): Promise<AgentDelegatedTaskDetail> => ({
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
    }));

    render(
      <SubagentInspector
        taskId="task-1"
        task={succeededChild}
        readDetail={readDetail}
        onPrefillPrompt={onPrefill}
      />,
    );

    expect(await screen.findByRole('heading', { name: '审阅结论：结构扎实' })).toBeVisible();
    expect(screen.getByText(/引用 res-abc123/)).toBeVisible();

    // Execution trace is collapsed by default when completed with output
    const traceToggle = screen.getByRole('button', { name: '查看执行轨迹（1 步）' });
    expect(traceToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(traceToggle);
    expect(await screen.findByText(/read_document · 第 01 篇博客草稿/)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '基于此结果追问' }));
    expect(onPrefill).toHaveBeenCalledWith(expect.stringContaining('内容审阅'), 'followup');
  });
});
