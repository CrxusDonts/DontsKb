import type { BackendComponents } from '@dontskb/api-client';
import { describe, expect, it } from 'vitest';
import {
  applyTaskEvent,
  applyWorkspaceDetailOutputs,
  type PersonalTask,
  retainActivity,
  type TaskEvent,
  type TaskSnapshot,
} from '../../../../../src/features/personal-agent/runtime/task-stream';
import {
  buildWorkspaceTaskData,
  countWorkspaceItems,
  partitionChatDeliverableOutputs,
  resolveCanvasToggleSummary,
  taskHasWorkspaceContent,
} from '../../../../../src/features/personal-agent/workspace/workspace-state';
import { matchesWorkspaceOutput } from '../../../../../src/features/personal-agent/workspace/workspace-types';

function makeTask(overrides: Partial<PersonalTask> = {}): PersonalTask {
  const now = '2026-11-20T00:00:00Z';
  return {
    id: 'task-1',
    conversationId: 'conv-1',
    goal: '分析销售数据并生成交互图表',
    goalRevision: 1,
    status: 'completed',
    modelId: 'm1',
    plan: '',
    toolCalls: 2,
    modelRequests: 1,
    activeMillis: 1500,
    authorization: 1,
    materials: [],
    proposals: [],
    deliveries: [],
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('workspace-state and SSE workspace events', () => {
  it('merges workspace_output and sandbox_command SSE events into PersonalTask', () => {
    const baseTask = makeTask({ status: 'running' });
    const snapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '数据分析',
        sequence: 1,
        attention: [],
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-20T00:00:00Z',
      },
      messages: [],
      tasks: [baseTask],
      references: [],
      sequence: 1,
    };

    const output: BackendComponents['schemas']['AgentWorkspaceOutput'] = {
      id: 'out-1',
      relativePath: 'outputs/report.html',
      workspacePath: '/home/user/workspace/outputs/report.html',
      fileName: 'report.html',
      role: 'output',
      contentType: 'text/html',
      size: 2048,
      sha256: 'a'.repeat(64),
      assetId: 'asset-html-1',
      sourceKind: 'explicit',
      version: 2,
      parentOutputId: 'out-0',
      createdAt: '2026-11-20T00:00:01Z',
      updatedAt: '2026-11-20T00:00:01Z',
    };

    const outputEvent: TaskEvent = {
      schemaVersion: 2,
      eventId: 'ev-2',
      conversationId: 'conv-1',
      taskId: 'task-1',
      sequence: 2,
      occurredAt: '2026-11-20T00:00:01Z',
      kind: 'workspace_output',
      payload: {
        sandbox: {
          kind: 'workspace_output',
          state: null,
          checkpointId: null,
          code: null,
          output,
        },
      },
    };

    const afterOutput = applyTaskEvent(snapshot, outputEvent);
    expect(afterOutput.sequence).toBe(2);
    expect(afterOutput.tasks[0]?.workspaceOutputs).toEqual([output]);

    const previousVersion = { ...output, version: 1, assetId: 'old-asset', sha256: 'b'.repeat(64) };
    const oldDetail = {
      taskId: baseTask.id,
      goalRevision: 1,
      outputs: [previousVersion],
      inputAssets: [],
      files: [],
      commands: [],
      sandbox: null,
    };
    const latest = afterOutput.tasks[0]!;
    expect(buildWorkspaceTaskData(latest, oldDetail).outputs[0]).toMatchObject(output);
    expect(
      buildWorkspaceTaskData({ ...latest, workspaceOutputs: [previousVersion] }, { ...oldDetail, outputs: [output] })
        .outputs[0],
    ).toMatchObject(output);
    expect(buildWorkspaceTaskData({ ...latest, goalRevision: 2, workspaceOutputs: [] }, oldDetail).outputs).toEqual([]);
    const resynced = retainActivity(
      { ...snapshot, tasks: [{ ...latest, workspaceOutputs: [previousVersion] }] },
      afterOutput,
    );
    expect(resynced.tasks[0]?.workspaceOutputs).toEqual([output]);
    const newerDetail = { ...oldDetail, outputs: [{ ...output, version: 3, assetId: 'detail-v3' }] };
    const afterDetail = applyWorkspaceDetailOutputs(afterOutput, newerDetail);
    expect(afterDetail.tasks[0]?.workspaceOutputs).toEqual(newerDetail.outputs);
    expect(afterDetail.sequence).toBe(afterOutput.sequence);
    expect(applyWorkspaceDetailOutputs(afterDetail, oldDetail)).toBe(afterDetail);
    expect(applyWorkspaceDetailOutputs(afterOutput, { ...newerDetail, goalRevision: 2 })).toBe(afterOutput);
    const explicit = { ...output, sourceKind: 'explicit' as const };
    const scanned = { ...output, sourceKind: 'auto_scan' as const };
    expect(
      buildWorkspaceTaskData({ ...latest, workspaceOutputs: [scanned] }, { ...oldDetail, outputs: [explicit] })
        .outputs[0]?.sourceKind,
    ).toBe('explicit');
    const stale = applyTaskEvent(afterOutput, {
      ...outputEvent,
      sequence: 3,
      payload: { sandbox: { ...outputEvent.payload.sandbox!, output: previousVersion } },
    });
    expect(stale.tasks[0]?.workspaceOutputs).toEqual([output]);

    const command: BackendComponents['schemas']['AgentSandboxCommand'] = {
      callId: 'call-1',
      command: 'python analyze.py',
      state: 'succeeded',
      exitCode: 0,
      stdout: 'Generated outputs/report.html',
      stderr: '',
      truncated: false,
      durationMs: 420,
      startedAt: '2026-11-20T00:00:00Z',
      finishedAt: '2026-11-20T00:00:01Z',
    };

    const cmdEvent: TaskEvent = {
      schemaVersion: 2,
      eventId: 'ev-3',
      conversationId: 'conv-1',
      taskId: 'task-1',
      sequence: 3,
      occurredAt: '2026-11-20T00:00:02Z',
      kind: 'sandbox_command',
      payload: {
        sandbox: {
          kind: 'sandbox_command',
          state: null,
          checkpointId: null,
          code: null,
          command,
        },
      },
    };

    const afterCmd = applyTaskEvent(afterOutput, cmdEvent);
    expect(afterCmd.sequence).toBe(3);
    expect(afterCmd.tasks[0]?.sandboxCommands).toEqual([command]);

    const model = buildWorkspaceTaskData(afterCmd.tasks[0]!);
    expect(taskHasWorkspaceContent(model)).toBe(true);
    expect(countWorkspaceItems(model)).toBe(1);
    expect(model.outputs[0]?.fileName).toBe('report.html');
    expect(model.commands[0]?.command).toBe('python analyze.py');
  });

  it('keeps idle plain-answer tasks out of the workspace', () => {
    const model = buildWorkspaceTaskData(makeTask());
    expect(taskHasWorkspaceContent(model)).toBe(false);
    expect(countWorkspaceItems(model)).toBe(0);
  });

  it('keeps deliverables in outputs while routing auto-scanned scratch scripts to files only', () => {
    const task = makeTask({
      workspaceOutputs: [
        {
          id: 'src-1',
          relativePath: 'draw_arch.py',
          workspacePath: '/home/user/workspace/draw_arch.py',
          fileName: 'draw_arch.py',
          role: 'source',
          contentType: 'text/x-python',
          size: 120,
          sha256: '1'.repeat(64),
          assetId: 'asset-src',
          sourceKind: 'auto_scan',
          version: 1,
          createdAt: '2026-11-20T00:00:00Z',
          updatedAt: '2026-11-20T00:00:00Z',
        },
        {
          id: 'src-explicit',
          relativePath: 'published_tool.py',
          workspacePath: '/home/user/workspace/published_tool.py',
          fileName: 'published_tool.py',
          role: 'source',
          contentType: 'text/x-python',
          size: 220,
          sha256: '4'.repeat(64),
          assetId: 'asset-src-explicit',
          sourceKind: 'explicit',
          version: 1,
          createdAt: '2026-11-20T00:00:00Z',
          updatedAt: '2026-11-20T00:00:00Z',
        },
        {
          id: 'out-auto',
          relativePath: 'outputs/data.csv',
          workspacePath: '/home/user/workspace/outputs/data.csv',
          fileName: 'data.csv',
          role: 'output',
          contentType: 'text/csv',
          size: 320,
          sha256: '2'.repeat(64),
          assetId: 'asset-csv',
          sourceKind: 'auto_scan',
          version: 1,
          createdAt: '2026-11-20T00:00:00Z',
          updatedAt: '2026-11-20T00:00:00Z',
        },
        {
          id: 'out-explicit',
          relativePath: 'outputs/chart.html',
          workspacePath: '/home/user/workspace/outputs/chart.html',
          fileName: 'chart.html',
          role: 'output',
          contentType: 'text/html',
          size: 512,
          sha256: '3'.repeat(64),
          assetId: 'asset-html',
          sourceKind: 'explicit',
          version: 1,
          createdAt: '2026-11-20T00:00:00Z',
          updatedAt: '2026-11-20T00:00:00Z',
        },
      ],
    });
    const model = buildWorkspaceTaskData(task);
    // Explicit outputs & explicit sources + role=output stay in primary outputs; auto_scan scratch script does not.
    expect(model.outputs.map(o => o.id)).toEqual(['out-explicit', 'src-explicit', 'out-auto']);
    expect(countWorkspaceItems(model)).toBe(3);
    // Auto-scanned scratch script remains in files for "文件与终端".
    expect(model.files.find(f => f.path === 'draw_arch.py')).toMatchObject({
      area: 'workspace',
      role: 'source',
      assetId: 'asset-src',
    });
  });

  it('never downgrades a terminal command from detail.commands back to a stale dispatched SSE command', () => {
    const task = makeTask({
      sandboxCommands: [
        {
          callId: 'call-99',
          command: 'python run.py',
          state: 'dispatched',
          exitCode: null,
          stdout: '',
          stderr: '',
          truncated: false,
          durationMs: null,
          startedAt: '2026-11-20T00:00:00Z',
          finishedAt: null,
        },
      ],
    });
    const detail: BackendComponents['schemas']['AgentTaskWorkspace'] = {
      taskId: task.id,
      goalRevision: 1,
      sandbox: null,
      inputAssets: [],
      outputs: [],
      files: [],
      commands: [
        {
          callId: 'call-99',
          command: 'python run.py',
          state: 'succeeded',
          exitCode: 0,
          stdout: 'done',
          stderr: '',
          truncated: false,
          durationMs: 250,
          startedAt: '2026-11-20T00:00:00Z',
          finishedAt: '2026-11-20T00:00:01Z',
        },
      ],
    };
    const model = buildWorkspaceTaskData(task, detail);
    expect(model.commands).toHaveLength(1);
    expect(model.commands[0]).toMatchObject({ state: 'succeeded', exitCode: 0, stdout: 'done', durationMs: 250 });
  });

  it('preserves incremental workspaceOutputs and inputAssets when a subsequent task update omits those fields', () => {
    const output: BackendComponents['schemas']['AgentWorkspaceOutput'] = {
      id: 'out-keep',
      relativePath: 'outputs/a.csv',
      workspacePath: '/home/user/workspace/outputs/a.csv',
      fileName: 'a.csv',
      role: 'output',
      contentType: 'text/csv',
      size: 64,
      sha256: 'f'.repeat(64),
      assetId: 'asset-a',
      sourceKind: 'auto_scan',
      version: 1,
      createdAt: '2026-11-20T00:00:00Z',
      updatedAt: '2026-11-20T00:00:00Z',
    };
    const inputAsset: BackendComponents['schemas']['AgentWorkspaceInputAsset'] = {
      assetId: 'in-1',
      fileName: 'raw.csv',
      contentType: 'text/csv',
      size: 32,
      sha256: 'e'.repeat(64),
    };
    const snapshot: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: 't',
        sequence: 1,
        attention: [],
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-20T00:00:00Z',
      },
      messages: [],
      tasks: [makeTask({ status: 'running', workspaceOutputs: [output], inputAssets: [inputAsset] })],
      references: [],
      sequence: 1,
    };
    const updatePayload = makeTask({ status: 'completed' });
    delete updatePayload.workspaceOutputs;
    delete updatePayload.inputAssets;
    const next = applyTaskEvent(snapshot, {
      schemaVersion: 2,
      eventId: 'ev-2',
      conversationId: 'conv-1',
      taskId: 'task-1',
      sequence: 2,
      occurredAt: '2026-11-20T00:00:02Z',
      kind: 'task',
      payload: { task: updatePayload },
    });
    expect(next.tasks[0]?.workspaceOutputs).toEqual([output]);
    expect(next.tasks[0]?.inputAssets).toEqual([inputAsset]);
  });

  it('resolves content-semantic topbar pill summaries and returns null for plain Q&A tasks', () => {
    const plain = buildWorkspaceTaskData(makeTask());
    expect(resolveCanvasToggleSummary(plain, null)).toBeNull();

    const withProposal = buildWorkspaceTaskData(
      makeTask({
        proposals: [
          {
            id: 'prop-1',
            taskId: 'task-1',
            kind: 'document_edit',
            targetId: 'doc-1',
            baseRevision: 1,
            goalRevision: 1,
            summary: '修改文档',
            digest: 'a'.repeat(64),
            status: 'pending',
            expiresAt: '2099-01-01T00:00:00Z',
          },
        ],
      }),
    );
    expect(resolveCanvasToggleSummary(withProposal, null)).toMatchObject({
      kind: 'review',
      label: '审阅',
      paneTitle: '变更审阅',
      count: 1,
      defaultProposalId: 'prop-1',
    });

    const filesOnly = buildWorkspaceTaskData(
      makeTask({
        workspaceOutputs: [
          {
            id: 'src-1',
            relativePath: 'script.py',
            workspacePath: '/home/user/workspace/script.py',
            fileName: 'script.py',
            role: 'source',
            contentType: 'text/x-python',
            size: 100,
            sha256: '1'.repeat(64),
            assetId: 'asset-py',
            sourceKind: 'auto_scan',
            version: 1,
            createdAt: '2026-11-20T00:00:00Z',
            updatedAt: '2026-11-20T00:00:00Z',
          },
        ],
      }),
    );
    expect(resolveCanvasToggleSummary(filesOnly, null)).toMatchObject({
      kind: 'files',
      label: '文件',
      paneTitle: '文件与终端',
      count: 1,
      defaultTab: 'files',
    });

    const subagentsOnly = buildWorkspaceTaskData(
      makeTask({
        delegatedTasks: [
          {
            id: 'child-1',
            role: '知识调研',
            goal: '读取架构文档',
            status: 'running',
            currentActivity: 'read_document · 第 1 页',
            iterationCount: 2,
            maxIterations: 12,
            traceVersion: 3,
          },
          {
            id: 'child-2',
            role: '内容审阅',
            goal: '审阅初稿',
            status: 'succeeded',
            summary: '提出 3 条修改意见',
          },
        ],
      }),
    );
    expect(taskHasWorkspaceContent(subagentsOnly)).toBe(true);
    expect(subagentsOnly.delegatedTasks).toHaveLength(2);
    expect(resolveCanvasToggleSummary(subagentsOnly, null)).toMatchObject({
      kind: 'subagents',
      label: '子任务',
      paneTitle: '子任务',
      count: 2,
      defaultTab: 'subagents',
      runningSubagents: true,
    });
  });

  it('partitions explicit chat deliverables away from auto-scanned process PNGs while keeping all files in workspace', () => {
    const now = '2026-12-10T00:00:00Z';
    const explicitHtml: BackendComponents['schemas']['AgentWorkspaceOutput'] = {
      id: 'out-main',
      relativePath: 'outputs/interactive_report.html',
      workspacePath: '/home/user/workspace/outputs/interactive_report.html',
      fileName: 'interactive_report.html',
      role: 'output',
      contentType: 'text/html',
      size: 62_464,
      sha256: 'a'.repeat(64),
      assetId: 'asset-main',
      sourceKind: 'explicit',
      version: 4,
      createdAt: now,
      updatedAt: now,
    };
    const autoPngs: BackendComponents['schemas']['AgentWorkspaceOutput'][] = Array.from({ length: 5 }, (_, idx) => ({
      id: `out-png-${idx + 1}`,
      relativePath: `outputs/check_${idx + 1}.png`,
      workspacePath: `/home/user/workspace/outputs/check_${idx + 1}.png`,
      fileName: `check_${idx + 1}.png`,
      role: 'output',
      contentType: 'image/png',
      size: 12_000,
      sha256: String(idx + 1).repeat(64),
      assetId: `asset-png-${idx + 1}`,
      sourceKind: 'auto_scan',
      version: 1,
      createdAt: now,
      updatedAt: now,
    }));
    const scratchScript: BackendComponents['schemas']['AgentWorkspaceOutput'] = {
      id: 'src-verify',
      relativePath: 'verify.py',
      workspacePath: '/home/user/workspace/verify.py',
      fileName: 'verify.py',
      role: 'source',
      contentType: 'text/x-python',
      size: 512,
      sha256: 'f'.repeat(64),
      assetId: 'asset-py',
      sourceKind: 'auto_scan',
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const allOutputs = [explicitHtml, ...autoPngs, scratchScript];

    const partitioned = partitionChatDeliverableOutputs('task-1', allOutputs, []);
    expect(partitioned.primaryOutputs.map(item => item.id)).toEqual(['out-main']);
    expect(partitioned.secondaryOutputs.map(item => item.id)).toEqual([
      'out-png-1',
      'out-png-2',
      'out-png-3',
      'out-png-4',
      'out-png-5',
      'src-verify',
    ]);

    // Right-side "文件与终端" tab retains full visibility of every sandbox file.
    const workspaceData = buildWorkspaceTaskData(makeTask({ workspaceOutputs: allOutputs }));
    expect(workspaceData.files).toHaveLength(7);
    expect(workspaceData.files.some(file => file.path === 'outputs/check_3.png')).toBe(true);
    expect(workspaceData.files.some(file => file.path === 'verify.py')).toBe(true);

    // Backward compatibility: when no explicit output or output delivery exists, non-source auto_scan outputs remain primary.
    const legacy = partitionChatDeliverableOutputs('task-1', [...autoPngs, scratchScript], []);
    expect(legacy.primaryOutputs.map(item => item.id)).toEqual([
      'out-png-1',
      'out-png-2',
      'out-png-3',
      'out-png-4',
      'out-png-5',
    ]);
    expect(legacy.secondaryOutputs.map(item => item.id)).toEqual(['src-verify']);

    // matchesWorkspaceOutput supports version=0 fallback from inline refs while keeping explicit version matching strict.
    expect(
      matchesWorkspaceOutput({ kind: 'output', taskId: 'task-1', id: 'out-main', version: 0 }, 'task-1', explicitHtml),
    ).toBe(true);
    expect(
      matchesWorkspaceOutput({ kind: 'output', taskId: 'task-1', id: 'out-main', version: 4 }, 'task-1', explicitHtml),
    ).toBe(true);
    expect(
      matchesWorkspaceOutput({ kind: 'output', taskId: 'task-1', id: 'out-main', version: 3 }, 'task-1', explicitHtml),
    ).toBe(false);
  });
});
