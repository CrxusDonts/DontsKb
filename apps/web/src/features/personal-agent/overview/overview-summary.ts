import type { BackendComponents } from '@dontskb/api-client';
import type { AgentDelegatedTask } from '../messages/delegated-task-meta';
import type { PersonalTask } from '../runtime/task-stream';
import { mergeWorkspaceOutputs } from '../runtime/workspace-outputs';
import {
  isPrimaryDeliverableOutput,
  isRunningSandboxCommand,
  mergeWorkspaceCommands,
} from '../workspace/workspace-state';

export type TaskWorkspaceApiData = BackendComponents['schemas']['AgentTaskWorkspace'];
type AgentProposal = BackendComponents['schemas']['AgentProposal'];

const OTHER_PROPOSAL_KINDS = new Set(['user_input', 'mcp_access', 'mcp_action', 'capture_note']);

export type OverviewReviewTarget =
  | { kind: 'open-review'; taskId: string; proposalId: string }
  | { kind: 'scroll-proposal'; taskId: string; proposalId: string };

export type OverviewOutputsTarget = { kind: 'open-outputs'; taskId: string } | { kind: 'open-files'; taskId: string };

export interface OverviewSubagentEntry {
  taskId: string;
  taskIndex: number;
  childIndex: number;
  child: AgentDelegatedTask;
  isTimeout: boolean;
}

export interface ConversationOverviewSummary {
  hasTasks: boolean;
  effectiveTaskCount: number;
  pendingTotal: number;
  runningCount: number;
  approvalMode: 'default' | 'bypass';
  schedulesCount: number;
  review: {
    pendingDocCount: number;
    autoAppliedDocCount: number;
    appliedDocCount: number;
    totalDocCount: number;
    pendingOtherCount: number;
    isCurrent: boolean;
    primaryLabel: string;
    secondaryLabel?: string | undefined;
    target: OverviewReviewTarget | null;
  };
  outputsAndFiles: {
    deliverablesCount: number;
    otherFilesCount: number;
    materialsCount: number;
    hasActiveSandbox: boolean;
    trailingLabel: string;
    target: OverviewOutputsTarget | null;
  };
  terminal: {
    commandCount: number;
    runningCommandCount: number;
    hasSandboxTerminal: boolean;
    trailingLabel: string;
    targetTaskId: string | null;
  };
  trace: {
    totalToolCalls: number;
    totalActiveMillis: number;
    hasRunningTask: boolean;
    trailingLabel: string;
    targetTaskId: string | null;
  };
  subagents: {
    entries: OverviewSubagentEntry[];
    total: number;
    runningCount: number;
    succeededCount: number;
    failedCount: number;
    cancelledCount: number;
  };
}

export interface BuildConversationOverviewParams {
  tasks: readonly PersonalTask[];
  cachedWorkspaceDetails?: Record<string, TaskWorkspaceApiData> | undefined;
  approvalMode?: 'default' | 'bypass' | undefined;
  schedulesCount?: number | undefined;
}

export function formatCompactDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 600) return `${seconds.toFixed(1)}s`;
  const totalSeconds = Math.round(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const rem = totalSeconds % 60;
  return `${mins}m ${rem}s`;
}

function matchCachedWorkspace(
  task: PersonalTask,
  cachedWorkspaceDetails?: Record<string, TaskWorkspaceApiData>,
): TaskWorkspaceApiData | undefined {
  const detail = cachedWorkspaceDetails?.[task.id];
  if (!detail) return undefined;
  if (detail.taskId && detail.taskId !== task.id) return undefined;
  if (
    typeof detail.goalRevision === 'number' &&
    typeof task.goalRevision === 'number' &&
    detail.goalRevision !== task.goalRevision
  ) {
    return undefined;
  }
  return detail;
}

export function buildConversationOverview({
  tasks,
  cachedWorkspaceDetails,
  approvalMode = 'default',
  schedulesCount = 0,
}: BuildConversationOverviewParams): ConversationOverviewSummary {
  const effectiveTasks = tasks.filter(
    task => task.queueDisposition !== 'removed' && task.queueDisposition !== 'applied',
  );

  // 1. Reviews & Changes
  const docProposals: { taskId: string; taskIndex: number; proposal: AgentProposal }[] = [];
  const pendingOtherProposals: { taskId: string; taskIndex: number; proposal: AgentProposal }[] = [];

  // 2. Outputs & Files
  let deliverablesCount = 0;
  let otherWorkspaceFilePathsCount = 0;
  const dedupedMaterialIds = new Set<string>();
  let hasActiveSandbox = false;
  let latestDeliverableTaskId: string | null = null;
  let latestFilesTaskId: string | null = null;

  // 3. Terminal
  let commandCount = 0;
  let runningCommandCount = 0;
  let hasSandboxTerminal = false;
  let latestRunningCommandTaskId: string | null = null;
  let latestCommandTaskId: string | null = null;
  let latestSandboxTerminalTaskId: string | null = null;

  // 4. Execution Trace
  let totalToolCalls = 0;
  let totalActiveMillis = 0;
  let hasRunningTask = false;
  let latestRunningTaskId: string | null = null;

  // 5. Subagents
  const subagentEntries: OverviewSubagentEntry[] = [];
  let runningSubagents = 0;
  let succeededSubagents = 0;
  let failedSubagents = 0;
  let cancelledSubagents = 0;

  for (let taskIndex = 0; taskIndex < effectiveTasks.length; taskIndex++) {
    const task = effectiveTasks[taskIndex]!;
    const detail = matchCachedWorkspace(task, cachedWorkspaceDetails);

    // Proposals
    for (const proposal of task.proposals ?? []) {
      if (proposal.kind === 'document_edit' || proposal.kind === 'document_create') {
        docProposals.push({ taskId: task.id, taskIndex, proposal });
      } else if (OTHER_PROPOSAL_KINDS.has(proposal.kind) && proposal.status === 'pending') {
        pendingOtherProposals.push({ taskId: task.id, taskIndex, proposal });
      }
    }

    // Outputs & Files
    const mergedOutputs = mergeWorkspaceOutputs(task.workspaceOutputs ?? [], detail?.outputs ?? []);
    const deliverables = mergedOutputs.filter(isPrimaryDeliverableOutput);
    const deliverablePaths = new Set<string>();
    for (const output of deliverables) {
      const path = output.relativePath || output.workspacePath;
      if (path) deliverablePaths.add(path);
    }
    if (deliverables.length > 0) {
      deliverablesCount += deliverables.length;
      latestDeliverableTaskId = task.id;
    }

    const otherFilePaths = new Set<string>();
    const inputAssetIds = new Set<string>();
    for (const asset of [...(task.inputAssets ?? []), ...(detail?.inputAssets ?? [])]) {
      if (inputAssetIds.has(asset.assetId)) continue;
      inputAssetIds.add(asset.assetId);
      const path = asset.sandboxPath || `inputs/files/${asset.fileName}`;
      if (!deliverablePaths.has(path)) otherFilePaths.add(path);
    }
    for (const file of detail?.files ?? []) {
      const path = file.relativePath || file.workspacePath;
      if (path && !deliverablePaths.has(path)) otherFilePaths.add(path);
    }
    for (const output of mergedOutputs) {
      if (isPrimaryDeliverableOutput(output)) continue;
      const path = output.relativePath || output.workspacePath;
      if (path && !deliverablePaths.has(path)) otherFilePaths.add(path);
    }
    otherWorkspaceFilePathsCount += otherFilePaths.size;

    const taskMaterials = task.materials ?? [];
    for (const mat of taskMaterials) {
      dedupedMaterialIds.add(mat.id);
    }

    const sandbox = detail?.sandbox ?? task.sandbox;
    const taskSandboxActive = sandbox != null && sandbox.status !== 'not_started';
    if (taskSandboxActive) hasActiveSandbox = true;
    if (otherFilePaths.size > 0 || taskMaterials.length > 0 || taskSandboxActive) {
      latestFilesTaskId = task.id;
    }

    // Terminal
    const mergedCommands = mergeWorkspaceCommands(detail?.commands, task.sandboxCommands);
    if (mergedCommands.length > 0) {
      commandCount += mergedCommands.length;
      latestCommandTaskId = task.id;
      const taskRunningCmds = mergedCommands.filter(isRunningSandboxCommand).length;
      if (taskRunningCmds > 0) {
        runningCommandCount += taskRunningCmds;
        latestRunningCommandTaskId = task.id;
      }
    }
    const taskHasSandboxTerminal =
      sandbox != null && sandbox.status !== 'not_started' && sandbox.executionStatus !== 'not_run';
    if (taskHasSandboxTerminal) {
      hasSandboxTerminal = true;
      latestSandboxTerminalTaskId = task.id;
    }

    // Execution Trace
    totalToolCalls += task.executionUsage?.toolAttempts ?? task.toolCalls ?? 0;
    totalActiveMillis += task.activeMillis ?? 0;
    if (task.status === 'running' || task.status === 'stopping') {
      hasRunningTask = true;
      latestRunningTaskId = task.id;
    }

    // Subagents
    const delegated = task.delegatedTasks ?? [];
    for (let childIndex = 0; childIndex < delegated.length; childIndex++) {
      const child = delegated[childIndex]!;
      if (child.status === 'running') runningSubagents++;
      else if (child.status === 'succeeded') succeededSubagents++;
      else if (child.status === 'failed') failedSubagents++;
      else if (child.status === 'cancelled') cancelledSubagents++;
      subagentEntries.push({
        taskId: task.id,
        taskIndex,
        childIndex,
        child,
        isTimeout: child.status === 'failed' && child.errorCode === 'timeout',
      });
    }
  }

  // Review aggregation & target selection
  const pendingDocs = docProposals.filter(entry => entry.proposal.status === 'pending');
  const autoAppliedDocs = docProposals.filter(
    entry => entry.proposal.status === 'applied' && entry.proposal.autoApproved === true,
  );
  const appliedDocs = docProposals.filter(entry => entry.proposal.status === 'applied' && !entry.proposal.autoApproved);
  const pendingDocCount = pendingDocs.length;
  const autoAppliedDocCount = autoAppliedDocs.length;
  const appliedDocCount = appliedDocs.length;
  const totalDocCount = docProposals.length;
  const pendingOtherCount = pendingOtherProposals.length;

  let reviewTarget: OverviewReviewTarget | null = null;
  if (pendingDocCount === 0 && pendingOtherCount > 0) {
    const latestOther = pendingOtherProposals.at(-1)!;
    reviewTarget = {
      kind: 'scroll-proposal',
      taskId: latestOther.taskId,
      proposalId: latestOther.proposal.id,
    };
  } else if (totalDocCount > 0) {
    const preferred = pendingDocs.at(-1) ?? autoAppliedDocs.at(-1) ?? docProposals.at(-1)!;
    reviewTarget = {
      kind: 'open-review',
      taskId: preferred.taskId,
      proposalId: preferred.proposal.id,
    };
  }

  let reviewPrimaryLabel = '暂无';
  let reviewSecondaryLabel: string | undefined;
  const reviewIsCurrent = pendingDocCount > 0 || pendingOtherCount > 0;
  if (pendingDocCount > 0) {
    reviewPrimaryLabel = `待确认 ${pendingDocCount}`;
    if (autoAppliedDocCount > 0) {
      reviewSecondaryLabel = `· 自动 ${autoAppliedDocCount}`;
    }
  } else if (pendingOtherCount > 0) {
    reviewPrimaryLabel = `待处理 ${pendingOtherCount}`;
  } else if (autoAppliedDocCount > 0) {
    reviewPrimaryLabel =
      totalDocCount > autoAppliedDocCount ? `共 ${totalDocCount} 项` : `已自动编辑 ${autoAppliedDocCount}`;
  } else if (totalDocCount > 0) {
    reviewPrimaryLabel = `${totalDocCount} 项变更`;
  }

  // Outputs & Files label + target
  const materialsCount = dedupedMaterialIds.size;
  const otherFilesCount = otherWorkspaceFilePathsCount + materialsCount;
  let outputsTrailingLabel = '暂无';
  if (deliverablesCount > 0 && otherFilesCount > 0) {
    outputsTrailingLabel = `${deliverablesCount} 产物 · ${otherFilesCount} 文件`;
  } else if (deliverablesCount > 0) {
    outputsTrailingLabel = `${deliverablesCount} 项产物`;
  } else if (otherFilesCount > 0) {
    outputsTrailingLabel = `${otherFilesCount} 份文件`;
  } else if (hasActiveSandbox) {
    outputsTrailingLabel = '工作区就绪';
  }
  const outputsTarget: OverviewOutputsTarget | null =
    deliverablesCount > 0 && latestDeliverableTaskId
      ? { kind: 'open-outputs', taskId: latestDeliverableTaskId }
      : (otherFilesCount > 0 || hasActiveSandbox) && latestFilesTaskId
        ? { kind: 'open-files', taskId: latestFilesTaskId }
        : null;

  // Terminal label + target
  let terminalTrailingLabel = '未使用';
  if (runningCommandCount > 0) {
    terminalTrailingLabel = `${runningCommandCount} 运行中`;
  } else if (commandCount > 0) {
    terminalTrailingLabel = `${commandCount} 条命令`;
  } else if (hasSandboxTerminal) {
    terminalTrailingLabel = '点击查看';
  }
  const terminalTargetTaskId = latestRunningCommandTaskId ?? latestCommandTaskId ?? latestSandboxTerminalTaskId;

  // Trace label + target
  const durationText = formatCompactDuration(totalActiveMillis);
  let traceTrailingLabel = '暂无';
  if (effectiveTasks.length > 0) {
    if (hasRunningTask) {
      traceTrailingLabel = '执行中';
    } else if (totalToolCalls > 0) {
      traceTrailingLabel = durationText ? `${totalToolCalls} 次调用 · ${durationText}` : `${totalToolCalls} 次调用`;
    } else {
      traceTrailingLabel = durationText
        ? `${effectiveTasks.length} 轮任务 · ${durationText}`
        : `${effectiveTasks.length} 轮任务`;
    }
  }
  const traceTargetTaskId = latestRunningTaskId ?? effectiveTasks.at(-1)?.id ?? null;

  // Subagent stable sort: running first, then newest task descending, then childIndex ascending
  subagentEntries.sort((a, b) => {
    const aRunning = a.child.status === 'running' ? 0 : 1;
    const bRunning = b.child.status === 'running' ? 0 : 1;
    if (aRunning !== bRunning) return aRunning - bRunning;
    if (a.taskIndex !== b.taskIndex) return b.taskIndex - a.taskIndex;
    return a.childIndex - b.childIndex;
  });

  return {
    hasTasks: effectiveTasks.length > 0,
    effectiveTaskCount: effectiveTasks.length,
    pendingTotal: pendingDocCount + pendingOtherCount,
    runningCount: runningSubagents + runningCommandCount,
    approvalMode,
    schedulesCount,
    review: {
      pendingDocCount,
      autoAppliedDocCount,
      appliedDocCount,
      totalDocCount,
      pendingOtherCount,
      isCurrent: reviewIsCurrent,
      primaryLabel: reviewPrimaryLabel,
      secondaryLabel: reviewSecondaryLabel,
      target: reviewTarget,
    },
    outputsAndFiles: {
      deliverablesCount,
      otherFilesCount,
      materialsCount,
      hasActiveSandbox,
      trailingLabel: outputsTrailingLabel,
      target: outputsTarget,
    },
    terminal: {
      commandCount,
      runningCommandCount,
      hasSandboxTerminal,
      trailingLabel: terminalTrailingLabel,
      targetTaskId: terminalTargetTaskId,
    },
    trace: {
      totalToolCalls,
      totalActiveMillis,
      hasRunningTask,
      trailingLabel: traceTrailingLabel,
      targetTaskId: traceTargetTaskId,
    },
    subagents: {
      entries: subagentEntries,
      total: subagentEntries.length,
      runningCount: runningSubagents,
      succeededCount: succeededSubagents,
      failedCount: failedSubagents,
      cancelledCount: cancelledSubagents,
    },
  };
}
