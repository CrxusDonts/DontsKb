import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TraceWaterfall } from '../../../../../src/features/personal-agent/cuelark/trace-waterfall';
import type { AgentDelegatedTaskDetail } from '../../../../../src/features/personal-agent/messages/delegated-task-meta';
import type { ExecutionApi, ExecutionItem } from '../../../../../src/features/personal-agent/messages/execution-item';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';
import { buildTaskTraceSpans } from '../../../../../src/features/personal-agent/workspace/trace-builder';
import { TraceTab } from '../../../../../src/features/personal-agent/workspace/trace-tab';

afterEach(cleanup);

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  return {
    id: 'task-trace',
    modelName: 'historical-model',
    conversationId: 'conv-1',
    goal: '并行审阅两篇文章并汇总修订建议',
    goalRevision: 1,
    status: 'completed',
    modelRequests: 4,
    toolCalls: 3,
    activeMillis: 30_000,
    historyTurns: 1,
    historyOmitted: 0,
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: '2026-12-05T10:02:00.000Z',
    materials: [],
    proposals: [],
    deliveries: [],
    executionUsage: {
      modelAttempts: 4,
      toolAttempts: 3,
      inputTokens: 12_000,
      outputTokensUsed: 3_400,
      outputTokensReserved: 4_000,
      outputUsageUnknownAttempts: 0,
    },
    ...overrides,
  } as PersonalTask;
}

describe('buildTaskTraceSpans', () => {
  it('returns empty spans safely when task has no executionItems and no delegatedTasks', () => {
    const result = buildTaskTraceSpans({
      task: makeTask({ toolCalls: 0, delegatedTasks: [] }),
      executionItems: [],
    });
    expect(result.spans).toEqual([]);
    expect(result.hasRunning).toBe(false);
  });

  it('builds a 3-level hierarchy nesting delegatedTasks inside matching delegate_tasks window and attaches loaded steps', () => {
    const items: ExecutionItem[] = [
      {
        id: 'item-1',
        taskId: 'task-trace',
        callId: 'call-1',
        kind: 'tool',
        name: 'read_document',
        displayLabel: '读取文章',
        status: 'completed',
        preview: 'doc-1',
        outputPreview: 'ok',
        durationMillis: 1200,
        startedAt: '2026-12-05T10:00:01.000Z',
        finishedAt: '2026-12-05T10:00:02.200Z',
        revision: 1,
        workspacePath: 'outputs/draft.md',
      },
      {
        id: 'item-delegate',
        taskId: 'task-trace',
        callId: 'call-2',
        kind: 'tool',
        name: 'delegate_tasks',
        displayLabel: '分派子任务',
        status: 'completed',
        preview: '2 subagents',
        outputPreview: 'done',
        durationMillis: 25_000,
        startedAt: '2026-12-05T10:00:05.000Z',
        finishedAt: '2026-12-05T10:00:30.000Z',
        revision: 1,
      },
      {
        id: 'item-msg',
        taskId: 'task-trace',
        callId: 'call-3',
        kind: 'message',
        name: 'assistant',
        status: 'completed',
        preview: '汇总回复',
        outputPreview: '',
        durationMillis: 2000,
        startedAt: '2026-12-05T10:01:55.000Z',
        finishedAt: '2026-12-05T10:01:57.000Z',
        revision: 1,
      },
    ];

    const task = makeTask({
      activeMillis: 28_000,
      delegatedTasks: [
        {
          id: 'child-1',
          role: '读者视角审阅',
          goal: '逐段审阅第1篇',
          status: 'succeeded',
          durationMs: 20_000,
          traceVersion: 2,
          startedAt: '2026-12-05T10:00:06.000Z',
          finishedAt: '2026-12-05T10:00:26.000Z',
        },
        {
          id: 'child-2',
          role: '协议核对',
          goal: '核对字段一致性',
          status: 'failed',
          errorCode: 'timeout',
          durationMs: 22_000,
          traceVersion: 1,
          startedAt: '2026-12-05T10:00:06.500Z',
          finishedAt: '2026-12-05T10:00:28.500Z',
        },
      ],
    });

    const delegatedDetails: Record<string, AgentDelegatedTaskDetail> = {
      'child-1': {
        task: task.delegatedTasks![0]!,
        steps: [
          {
            id: 'step-1',
            stepNo: 1,
            kind: 'thinking',
            status: 'completed',
            title: '思考提纲',
            durationMs: 4000,
            startedAt: '2026-12-05T10:00:07.000Z',
            finishedAt: '2026-12-05T10:00:11.000Z',
          },
          {
            id: 'step-2',
            stepNo: 2,
            kind: 'tool_call',
            status: 'completed',
            title: 'read_document',
            durationMs: 1500,
            startedAt: '2026-12-05T10:00:12.000Z',
            finishedAt: '2026-12-05T10:00:13.500Z',
          },
        ],
        materials: [],
      },
    };

    const result = buildTaskTraceSpans({ task, executionItems: items, delegatedDetails });
    expect(result.spans).toHaveLength(1);
    const root = result.spans[0]!;
    expect(root.id).toBe('task:task-trace');
    expect(root.kind).toBe('agent');
    expect(root.tokens).toBe(15_400);
    // Wall clock ~117s vs activeMillis 28s -> explicit wall vs active tooltip detail
    expect(root.tooltipDetail).toMatch(/墙钟.*主动执行/);

    // Root children: read_document, delegate_tasks (with nested child-1 & child-2!), message
    expect(root.children?.map(c => c.name)).toEqual(['读取文章', '分派子任务', '模型输出']);
    const delegateSpan = root.children![1]!;
    expect(delegateSpan.children).toHaveLength(2);
    expect(delegateSpan.children![0]!.name).toBe('读者视角审阅');
    expect(delegateSpan.children![0]!.children).toHaveLength(2);
    expect(delegateSpan.children![0]!.children![0]!.kind).toBe('llm');
    expect(delegateSpan.children![0]!.children![1]!.kind).toBe('tool');

    const child2Span = delegateSpan.children![1]!;
    expect(child2Span.error).toBe(true);
    expect(child2Span.expandable).toBe(true);
    expect(child2Span.children).toBeUndefined();
  });
});

describe('TraceWaterfall primitive', () => {
  it('renders empty state 暂无执行轨迹 without NaN or -Infinity when spans is empty', () => {
    const { container } = render(<TraceWaterfall spans={[]} />);
    expect(screen.getByText('暂无执行轨迹')).toBeVisible();
    expect(container.textContent).not.toContain('NaN');
    expect(container.textContent).not.toContain('Infinity');
    expect(container.textContent).not.toContain('$');
  });

  it('uses Native kb-reading-sheet rounded-kb-panel, col-start-2 aligned gridlines, extended 600s+ ruler, default-open streaming tree, and zero $cost', () => {
    const onSelectSpan = vi.fn();
    const { container, rerender } = render(
      <TraceWaterfall
        spans={[
          {
            id: 'root',
            name: '长任务执行',
            kind: 'agent',
            start: 0,
            end: 650,
            tokens: 42_800,
            children: [
              { id: 't1', name: '读取文档', kind: 'tool', start: 1, end: 5 },
              { id: 'm1', name: '模型输出', kind: 'llm', start: 5, end: 640 },
            ],
          },
        ]}
        onSelectSpan={onSelectSpan}
      />,
    );

    const root = container.querySelector('[data-slot="trace-waterfall"]')!;
    expect(root).toHaveClass(
      'kb-reading-sheet',
      'rounded-[14px]',
      'min-w-0',
      'max-w-full',
      'shrink-0',
      'flex',
      'flex-col',
      'overflow-hidden',
    );
    expect(root).not.toHaveClass('rounded-xl');
    expect(root.textContent).not.toContain('$');

    const rowsScroll = container.querySelector('[data-slot="trace-rows-scroll"]');
    expect(rowsScroll).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');

    // Gridlines live inside col-start-2 for exact alignment
    const gridlines = container.querySelector('[data-slot="trace-gridlines"]');
    expect(gridlines).toHaveClass('col-start-2');

    // Streaming newly arrived child node is open by default!
    rerender(
      <TraceWaterfall
        spans={[
          {
            id: 'root',
            name: '长任务执行',
            kind: 'agent',
            start: 0,
            end: 650,
            children: [
              { id: 't1', name: '读取文档', kind: 'tool', start: 1, end: 5 },
              {
                id: 'sub-new',
                name: '新到子智能体',
                kind: 'agent',
                start: 10,
                end: 100,
                children: [{ id: 'sub-step-1', name: '子步骤', kind: 'tool', start: 12, end: 20 }],
              },
            ],
          },
        ]}
        onSelectSpan={onSelectSpan}
      />,
    );
    expect(screen.getByText('子步骤')).toBeVisible();

    fireEvent.click(screen.getByText('读取文档'));
    expect(onSelectSpan).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
  });

  it('keeps ruler tick labels uncrowded (<= 6 ticks with hour formatting) even on multi-hour spans', () => {
    const { container } = render(
      <TraceWaterfall
        spans={[
          {
            id: 'root-long',
            name: '含等待确认的长时任务',
            kind: 'agent',
            start: 0,
            end: 14_400,
          },
        ]}
      />,
    );

    const tickNodes = Array.from(container.querySelectorAll('[data-slot="trace-ruler-tick"]'));
    expect(tickNodes.length).toBeGreaterThanOrEqual(2);
    expect(tickNodes.length).toBeLessThanOrEqual(6);
    expect(tickNodes.map(n => n.textContent)).toEqual(['0s', '1h', '2h', '3h']);
  });
});

describe('TraceTab lazy loading & interactions', () => {
  it('lazily fetches executionItems only when active, jumps to subagents on click, lazily loads subagent steps on expand, and opens tool file', async () => {
    const executionItems = vi.fn(async () => ({
      items: [
        {
          id: 'item-file',
          taskId: 'task-trace',
          callId: 'call-file',
          kind: 'tool' as const,
          name: 'write_file',
          displayLabel: '编写代码文件',
          status: 'completed' as const,
          preview: 'plot.py',
          outputPreview: 'wrote 42 lines',
          durationMillis: 600,
          startedAt: '2026-12-05T10:00:01.000Z',
          finishedAt: '2026-12-05T10:00:01.600Z',
          revision: 1,
          workspacePath: 'plot.py',
        },
      ],
    }));
    const executionItem = vi.fn(async () => ({
      item: {
        id: 'item-file',
        taskId: 'task-trace',
        callId: 'call-file',
        kind: 'tool' as const,
        name: 'write_file',
        status: 'completed' as const,
        preview: 'plot.py',
        outputPreview: 'wrote 42 lines',
        durationMillis: 600,
        startedAt: '2026-12-05T10:00:01.000Z',
        revision: 1,
      },
      input: '{"path":"plot.py"}',
      output: '{"ok":true}',
      inputTruncated: false,
      outputTruncated: false,
    }));
    const executionApi: ExecutionApi = { executionItems, executionItem };

    const readDelegatedTaskDetail = vi.fn(
      async (): Promise<AgentDelegatedTaskDetail> => ({
        task: task.delegatedTasks![0]!,
        steps: [
          {
            id: 'lazy-step-1',
            stepNo: 1,
            kind: 'tool_call',
            status: 'completed',
            title: 'search_knowledge',
            durationMs: 800,
            startedAt: '2026-12-05T10:00:03.000Z',
            finishedAt: '2026-12-05T10:00:03.800Z',
          },
        ],
        materials: [],
      }),
    );

    const task = makeTask({
      delegatedTasks: [
        {
          id: 'child-1',
          role: '知识调研',
          goal: '检索相关笔记',
          status: 'succeeded',
          durationMs: 5000,
          traceVersion: 1,
          startedAt: '2026-12-05T10:00:02.000Z',
          finishedAt: '2026-12-05T10:00:07.000Z',
        },
      ],
    });

    const onSelectSubagent = vi.fn();
    const onOpenWorkspaceFile = vi.fn();

    const view = render(
      <TraceTab
        task={task}
        active={false}
        scope="scope-1"
        executionApi={executionApi}
        readDelegatedTaskDetail={readDelegatedTaskDetail}
        onSelectSubagent={onSelectSubagent}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
      />,
    );

    // Inactive tab must not fetch!
    expect(executionItems).not.toHaveBeenCalled();

    // Activate tab -> fetches executionItems once
    view.rerender(
      <TraceTab
        task={task}
        active={true}
        scope="scope-1"
        executionApi={executionApi}
        readDelegatedTaskDetail={readDelegatedTaskDetail}
        onSelectSubagent={onSelectSubagent}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
      />,
    );

    await waitFor(() => expect(executionItems).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('编写代码文件')).toBeVisible();
    expect(screen.getByText('historical-model')).toBeVisible();
    expect(readDelegatedTaskDetail).not.toHaveBeenCalled();

    // Expand subagent chevron -> lazily fetches delegatedTaskDetail and displays nested step
    const subagentRow = screen.getByText('知识调研').closest('[role="treeitem"]') as HTMLElement;
    fireEvent.click(within(subagentRow).getByRole('button', { name: '展开' }));
    await waitFor(() => expect(readDelegatedTaskDetail).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('search_knowledge')).toBeVisible();

    // Clicking subagent row jumps to subagents tab
    fireEvent.click(screen.getByText('知识调研'));
    expect(onSelectSubagent).toHaveBeenCalledWith('task-trace', 'child-1');

    // Clicking tool row shows inspector with 在文件中查看 action
    fireEvent.click(screen.getByText('编写代码文件'));
    fireEvent.click(await screen.findByRole('button', { name: /在文件中查看/ }));
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith('task-trace', 'plot.py');
  });
});
