import type { BackendComponents } from '@dontskb/api-client';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentOverviewHub } from '../../../../../src/features/personal-agent/overview/agent-overview-hub';
import { buildConversationOverview } from '../../../../../src/features/personal-agent/overview/overview-summary';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

afterEach(cleanup);

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    goal: '默认任务目标',
    goalRevision: 1,
    status: 'completed',
    modelRequests: 1,
    toolCalls: 2,
    activeMillis: 12_300,
    historyTurns: 1,
    historyOmitted: 0,
    createdAt: '2026-12-05T08:00:00Z',
    updatedAt: '2026-12-05T08:00:12Z',
    materials: [],
    proposals: [],
    deliveries: [],
    ...overrides,
  } as PersonalTask;
}

describe('buildConversationOverview', () => {
  it('aggregates across multiple tasks, excludes removed/applied queued tasks, and ranks subagents running-first then newest-task-first', () => {
    const task1 = makeTask({
      id: 'task-1',
      toolCalls: 4,
      activeMillis: 15_000,
      materials: [
        {
          id: 'mat-1',
          documentId: 'doc-m1',
          captureId: null,
          externalSource: null,
          sha256: 'a'.repeat(64),
          readCharacters: 100,
          title: '材料一',
          revision: 1,
          characters: 100,
          byteSize: 100,
        },
        {
          id: 'mat-2',
          documentId: 'doc-m2',
          captureId: null,
          externalSource: null,
          sha256: 'b'.repeat(64),
          readCharacters: 200,
          title: '材料二',
          revision: 1,
          characters: 200,
          byteSize: 200,
        },
      ],
      proposals: [
        {
          id: 'prop-auto-1',
          taskId: 'task-1',
          kind: 'document_edit',
          targetId: 'doc-1',
          baseRevision: 1,
          goalRevision: 1,
          summary: '自动润色第1节',
          digest: 'd1',
          status: 'applied',
          autoApproved: true,
          expiresAt: '2026-12-06T00:00:00Z',
          updatedAt: '2026-12-05T08:01:00Z',
        },
        {
          id: 'prop-other-pending',
          taskId: 'task-1',
          kind: 'user_input',
          targetId: 'conv-1',
          baseRevision: 0,
          goalRevision: 1,
          summary: '确认大纲方向',
          digest: 'd2',
          status: 'pending',
          expiresAt: '2026-12-06T00:00:00Z',
        },
      ],
      delegatedTasks: [
        {
          id: 'child-old-done',
          role: '结构审阅',
          goal: '检查旧任务结构',
          status: 'succeeded',
          durationMs: 14_000,
        },
        {
          id: 'child-old-timeout',
          role: '深度检索',
          goal: '检索历史文章引用',
          status: 'failed',
          errorCode: 'timeout',
          durationMs: 180_000,
        },
      ],
    });

    const task2 = makeTask({
      id: 'task-2',
      toolCalls: 10,
      executionUsage: {
        modelCharges: 3,
        modelAttempts: 3,
        toolCharges: 14,
        toolAttempts: 14,
        outputTokensReserved: 1000,
        outputTokensUsed: 500,
        outputUsageUnknownAttempts: 0,
      },
      activeMillis: 27_300,
      materials: [
        {
          id: 'mat-1',
          documentId: 'doc-m1',
          captureId: null,
          externalSource: null,
          sha256: 'a'.repeat(64),
          readCharacters: 100,
          title: '材料一（重复引用）',
          revision: 1,
          characters: 100,
          byteSize: 100,
        },
      ],
      workspaceOutputs: [
        {
          id: 'out-1',
          relativePath: 'outputs/report.html',
          workspacePath: '/home/user/workspace/outputs/report.html',
          fileName: 'report.html',
          role: 'output',
          contentType: 'text/html',
          size: 512,
          sha256: 'a'.repeat(64),
          assetId: 'asset-1',
          sourceKind: 'explicit',
          version: 1,
          createdAt: '2026-12-05T08:00:00Z',
          updatedAt: '2026-12-05T08:00:10Z',
        },
        {
          id: 'src-1',
          relativePath: 'plot.py',
          workspacePath: '/home/user/workspace/plot.py',
          fileName: 'plot.py',
          role: 'source',
          contentType: 'text/x-python',
          size: 128,
          sha256: 'b'.repeat(64),
          assetId: 'asset-2',
          sourceKind: 'auto_scan',
          version: 1,
          createdAt: '2026-12-05T08:00:00Z',
          updatedAt: '2026-12-05T08:00:10Z',
        },
      ],
      proposals: [
        {
          id: 'prop-pending-doc',
          taskId: 'task-2',
          kind: 'document_edit',
          targetId: 'doc-2',
          baseRevision: 3,
          goalRevision: 1,
          summary: '修订第2节',
          digest: 'd3',
          status: 'pending',
          expiresAt: '2026-12-06T00:00:00Z',
        },
      ],
      delegatedTasks: [
        {
          id: 'child-new-done',
          role: '协议对照',
          goal: '核对 OpenAPI 字段差异',
          status: 'succeeded',
          durationMs: 12_000,
        },
        {
          id: 'child-new-running',
          role: '知识调研',
          goal: '梳理 Pi Agent Core 架构',
          status: 'running',
          iterationCount: 2,
          maxIterations: 8,
        },
      ],
    });

    const removedTask = makeTask({
      id: 'task-removed',
      queueDisposition: 'removed',
      toolCalls: 99,
      proposals: [
        {
          id: 'prop-removed',
          taskId: 'task-removed',
          kind: 'document_edit',
          targetId: 'doc-x',
          baseRevision: 1,
          goalRevision: 1,
          summary: '被移除的提案',
          digest: 'dx',
          status: 'pending',
          expiresAt: '2026-12-06T00:00:00Z',
        },
      ],
    });

    const appliedQueuedTask = makeTask({
      id: 'task-applied-queued',
      queueDisposition: 'applied',
      toolCalls: 50,
    });

    const summary = buildConversationOverview({
      tasks: [task1, task2, removedTask, appliedQueuedTask],
      cachedWorkspaceDetails: {},
      approvalMode: 'bypass',
      schedulesCount: 2,
    });

    expect(summary.hasTasks).toBe(true);
    expect(summary.effectiveTaskCount).toBe(2);

    // Review counts (removed task excluded)
    expect(summary.review.pendingDocCount).toBe(1);
    expect(summary.review.autoAppliedDocCount).toBe(1);
    expect(summary.review.totalDocCount).toBe(2);
    expect(summary.review.pendingOtherCount).toBe(1);
    expect(summary.review.isCurrent).toBe(true);
    expect(summary.review.target).toEqual({
      kind: 'open-review',
      taskId: 'task-2',
      proposalId: 'prop-pending-doc',
    });

    // Outputs & files: 1 primary deliverable + 1 scratch script + 2 deduplicated materials
    expect(summary.outputsAndFiles.deliverablesCount).toBe(1);
    expect(summary.outputsAndFiles.otherFilesCount).toBe(1);
    expect(summary.outputsAndFiles.materialsCount).toBe(2);
    expect(summary.outputsAndFiles.trailingLabel).toBe('1 项产物 · 1 份文件 · 2 份资料');
    expect(summary.outputsAndFiles.target).toEqual({ kind: 'open-outputs', taskId: 'task-2' });

    // Trace aggregates executionUsage.toolAttempts (14) + task1.toolCalls (4) = 18, activeMillis 42300ms
    expect(summary.trace.totalToolCalls).toBe(18);
    expect(summary.trace.totalActiveMillis).toBe(42_300);
    expect(summary.trace.targetTaskId).toBe('task-2');

    // Subagent ordering: running first, then newest task (task-2) before older task (task-1), preserving index within task
    expect(summary.subagents.entries.map(e => e.child.id)).toEqual([
      'child-new-running',
      'child-new-done',
      'child-old-done',
      'child-old-timeout',
    ]);
    expect(summary.subagents.entries.find(e => e.child.id === 'child-old-timeout')?.isTimeout).toBe(true);
    expect(summary.pendingTotal).toBe(2);
    expect(summary.runningCount).toBe(1);
    expect(summary.approvalMode).toBe('bypass');
    expect(summary.schedulesCount).toBe(2);
  });

  it('keeps terminal row enabled with 点击查看 for historical sandbox tasks before lazy workspace load', () => {
    const task = makeTask({
      id: 'task-hist-sandbox',
      sandbox: {
        status: 'closed',
        executionStatus: 'succeeded',
        outcome: null,
        resumable: false,
        deadline: null,
      },
      sandboxCommands: [],
    });

    const summary = buildConversationOverview({
      tasks: [task],
      cachedWorkspaceDetails: {},
    });

    expect(summary.terminal.commandCount).toBe(0);
    expect(summary.terminal.hasSandboxTerminal).toBe(true);
    expect(summary.terminal.trailingLabel).toBe('点击查看');
    expect(summary.terminal.targetTaskId).toBe('task-hist-sandbox');
  });

  it('merges cached workspace commands and detects running commands', () => {
    const task = makeTask({
      id: 'task-cmd',
      goalRevision: 1,
      sandbox: {
        status: 'running',
        executionStatus: 'dispatching',
        outcome: null,
        resumable: true,
        deadline: null,
      },
      sandboxCommands: [
        {
          callId: 'c-2',
          command: 'pytest',
          state: 'dispatched',
          exitCode: null,
          stdout: '',
          stderr: '',
          truncated: false,
          durationMs: null,
          startedAt: '2026-12-05T08:00:00Z',
          finishedAt: null,
        },
      ],
    });
    const cached: Record<string, BackendComponents['schemas']['AgentTaskWorkspace']> = {
      'task-cmd': {
        taskId: 'task-cmd',
        goalRevision: 1,
        sandbox: task.sandbox!,
        inputAssets: [],
        outputs: [],
        files: [],
        commands: [
          {
            callId: 'c-1',
            command: 'ls -la',
            state: 'succeeded',
            exitCode: 0,
            stdout: 'ok',
            stderr: '',
            truncated: false,
            durationMs: 120,
            startedAt: '2026-12-05T08:00:00Z',
            finishedAt: '2026-12-05T08:00:01Z',
          },
        ],
      },
    };

    const summary = buildConversationOverview({ tasks: [task], cachedWorkspaceDetails: cached });
    expect(summary.terminal.commandCount).toBe(2);
    expect(summary.terminal.runningCommandCount).toBe(1);
    expect(summary.terminal.trailingLabel).toBe('1 运行中');
    expect(summary.runningCount).toBe(1);
  });
});

describe('AgentOverviewHub', () => {
  function makeHandlers() {
    return {
      onOpenReview: vi.fn(),
      onOpenOutputsOrFiles: vi.fn(),
      onOpenTerminal: vi.fn(),
      onOpenTrace: vi.fn(),
      onOpenSubagent: vi.fn(),
      onOpenSkills: vi.fn(),
      onOpenConnections: vi.fn(),
      onOpenSchedules: vi.fn(),
      onOpenSettings: vi.fn(),
      onCloseWorkspace: vi.fn(),
    };
  }

  it('renders 4 trigger capsule states (idle-empty, idle, attention, active) accurately', () => {
    const handlers = makeHandlers();
    const emptySummary = buildConversationOverview({ tasks: [] });
    const view = render(<AgentOverviewHub summary={emptySummary} workspaceOpen={false} {...handlers} />);
    const emptyBtn = screen.getByRole('button', { name: /概览/ });
    expect(emptyBtn).toHaveAttribute('data-overview-state', 'idle-empty');
    expect(emptyBtn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(emptyBtn).toHaveAttribute('aria-expanded', 'false');

    const idleSummary = buildConversationOverview({ tasks: [makeTask()] });
    view.rerender(<AgentOverviewHub summary={idleSummary} workspaceOpen={false} {...handlers} />);
    expect(screen.getByRole('button', { name: /概览/ })).toHaveAttribute('data-overview-state', 'idle');

    const attentionSummary = buildConversationOverview({
      tasks: [
        makeTask({
          proposals: [
            {
              id: 'p-1',
              taskId: 'task-1',
              kind: 'document_edit',
              targetId: 'd-1',
              baseRevision: 1,
              goalRevision: 1,
              summary: '审阅',
              digest: 'd1',
              status: 'pending',
              expiresAt: '2026-12-06T00:00:00Z',
            },
          ],
        }),
      ],
    });
    view.rerender(<AgentOverviewHub summary={attentionSummary} workspaceOpen={false} {...handlers} />);
    const attentionBtn = screen.getByRole('button', { name: /概览，1 项待确认/ });
    expect(attentionBtn).toHaveAttribute('data-overview-state', 'attention');
    expect(attentionBtn).toHaveTextContent('概览 · 1');

    view.rerender(<AgentOverviewHub summary={idleSummary} workspaceOpen={true} {...handlers} />);
    expect(screen.getByRole('button', { name: /概览/ })).toHaveAttribute('data-overview-state', 'active');
  });

  it('renders 5 rows, inline 技能与连接 4-entry disclosure, and >6 subagent folding with timeout clock & jump callbacks', async () => {
    const handlers = makeHandlers();
    const subagents: BackendComponents['schemas']['AgentDelegatedTask'][] = Array.from({ length: 8 }, (_, idx) => ({
      id: `child-${idx + 1}`,
      role: idx === 0 ? '知识调研' : idx === 1 ? '深度检索' : `分析员 ${idx + 1}`,
      goal: `子任务目标 ${idx + 1}`,
      status: idx === 0 ? 'running' : idx === 1 ? 'failed' : idx === 2 ? 'cancelled' : 'succeeded',
      ...(idx === 1 ? { errorCode: 'timeout' as const } : {}),
      ...(idx === 0 ? { iterationCount: 2, maxIterations: 8 } : {}),
      ...(idx >= 3 ? { durationMs: (idx + 1) * 3000 } : {}),
    }));

    const summary = buildConversationOverview({
      tasks: [
        makeTask({
          id: 'task-main',
          toolCalls: 18,
          activeMillis: 42_300,
          sandbox: {
            status: 'closed',
            executionStatus: 'succeeded',
            outcome: null,
            resumable: false,
            deadline: null,
          },
          proposals: [
            {
              id: 'prop-1',
              taskId: 'task-main',
              kind: 'document_edit',
              targetId: 'doc-1',
              baseRevision: 1,
              goalRevision: 1,
              summary: '自动更新',
              digest: 'd1',
              status: 'applied',
              autoApproved: true,
              expiresAt: '2026-12-06T00:00:00Z',
            },
          ],
          delegatedTasks: subagents,
        }),
      ],
      approvalMode: 'bypass',
      schedulesCount: 1,
    });

    render(
      <AgentOverviewHub
        summary={summary}
        workspaceOpen={true}
        activeSubagent={{ taskId: 'task-main', childId: 'child-1' }}
        {...handlers}
      />,
    );

    const trigger = screen.getByRole('button', { name: /概览/ });
    fireEvent.click(trigger);

    const popover = await screen.findByRole('dialog', { name: '概览' });
    expect(within(popover).getByText('审阅与变更')).toBeVisible();
    expect(within(popover).getByText('已自动编辑 1')).toBeVisible();
    expect(within(popover).getByText('产物与文件')).toBeVisible();
    expect(within(popover).getByText('工作区就绪')).toBeVisible();
    expect(within(popover).getByText('终端')).toBeVisible();
    expect(within(popover).getByText('点击查看')).toBeVisible();
    expect(within(popover).getByText('执行轨迹')).toBeVisible();
    expect(within(popover).getByText('18 次调用 · 42.3s')).toBeVisible();
    expect(within(popover).getByText('收起工作区')).toBeVisible();

    // Subagent folding: 6 shown by default + 展开其余 2 个子智能体 (human role title only, zero raw goal leakage)
    expect(within(popover).getByText('知识调研')).toBeVisible();
    expect(within(popover).queryByText(/子任务目标 1/)).not.toBeInTheDocument();
    expect(within(popover).getByText('超时')).toBeVisible();
    expect(within(popover).getByText('已取消')).toBeVisible();
    expect(within(popover).queryByText('分析员 7')).not.toBeInTheDocument();
    fireEvent.click(within(popover).getByRole('button', { name: '展开其余 2 个子智能体' }));
    expect(within(popover).getByText('分析员 7')).toBeVisible();
    expect(within(popover).getByText('分析员 8')).toBeVisible();

    // Inline 技能与连接 disclosure (no nested popover)
    fireEvent.click(within(popover).getByRole('button', { name: /技能与连接/ }));
    expect(within(popover).getByRole('button', { name: /技能管理/ })).toBeVisible();
    expect(within(popover).getByRole('button', { name: /MCP 连接与授权/ })).toBeVisible();
    expect(within(popover).getByRole('button', { name: /定时任务/ })).toBeVisible();
    expect(within(popover).getByRole('button', { name: /全部 Agent 设置/ })).toBeVisible();

    // Clicking 执行轨迹 closes popover and invokes onOpenTrace
    fireEvent.click(within(popover).getByRole('button', { name: /执行轨迹/ }));
    expect(handlers.onOpenTrace).toHaveBeenCalledWith('task-main');
    expect(screen.queryByRole('dialog', { name: '概览' })).not.toBeInTheDocument();

    // Reopen and click a subagent row
    fireEvent.click(trigger);
    const popover2 = await screen.findByRole('dialog', { name: '概览' });
    fireEvent.click(within(popover2).getByRole('button', { name: /深度检索/ }));
    expect(handlers.onOpenSubagent).toHaveBeenCalledWith('task-main', 'child-2');
    expect(screen.queryByRole('dialog', { name: '概览' })).not.toBeInTheDocument();

    // Reopen and click 技能管理
    fireEvent.click(trigger);
    const popover3 = await screen.findByRole('dialog', { name: '概览' });
    fireEvent.click(within(popover3).getByRole('button', { name: /技能与连接/ }));
    fireEvent.click(within(popover3).getByRole('button', { name: /技能管理/ }));
    expect(handlers.onOpenSkills).toHaveBeenCalledTimes(1);
  });

  it('renders mobile bottom Sheet when compact is true with 44px+ touch targets', async () => {
    const handlers = makeHandlers();
    const summary = buildConversationOverview({ tasks: [makeTask()] });
    render(<AgentOverviewHub summary={summary} workspaceOpen={false} compact {...handlers} />);

    const trigger = screen.getByRole('button', { name: /概览/ });
    expect(trigger).toHaveClass('min-h-11');
    fireEvent.click(trigger);

    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveAttribute('data-slot', 'sheet-content');
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    const traceBtn = within(sheet).getByRole('button', { name: /执行轨迹/ });
    expect(traceBtn).toHaveClass('min-h-[54px]');
    fireEvent.click(traceBtn);
    expect(handlers.onOpenTrace).toHaveBeenCalledWith('task-1');
  });
});
