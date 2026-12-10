import type { BackendComponents } from '@dontskb/api-client';
import type { PersonalTask } from '../runtime/task-stream';
import { mergeWorkspaceOutputs, outputDelivery } from '../runtime/workspace-outputs';
import type {
  WorkspaceCommandEntry,
  WorkspaceFileEntry,
  WorkspaceInputAssetItem,
  WorkspaceOutputItem,
  WorkspaceTab,
  WorkspaceTaskData,
} from './workspace-types';

type TaskWorkspaceApiData = BackendComponents['schemas']['AgentTaskWorkspace'];

function fileNameFromPath(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path;
}

function areaOfPath(path: string, role?: string | null): WorkspaceFileEntry['area'] {
  const normalized = path.replace(/^\/+/, '');
  if (normalized.startsWith('inputs/')) return 'inputs';
  if (normalized.startsWith('outputs/') || role === 'output' || role === 'outputs') return 'outputs';
  return 'workspace';
}

/**
 * Deliverables shown in the primary "产物" tab and chat output chips.
 * Auto-scanned scratch scripts (`role === 'source' && sourceKind !== 'explicit'`)
 * stay in the "文件与终端" tab so code stays behind the scenes while deliverables lead.
 */
export function isPrimaryDeliverableOutput(item: {
  role?: string | null | undefined;
  sourceKind?: string | null | undefined;
}): boolean {
  if (item.sourceKind === 'explicit') return true;
  return item.role !== 'source';
}

type WorkspaceOutputRecord = BackendComponents['schemas']['AgentWorkspaceOutput'];
type DeliveryRecord = BackendComponents['schemas']['AgentDeliveryItem'];

/**
 * Separates user-facing chat deliverables from background workspace files.
 * - When a task has any explicit output (`sourceKind === 'explicit'`) or any delivered/draft
 *   `output` delivery item, only those explicit/delivered outputs lead in the chat stream;
 *   remaining `auto_scan` artifacts (such as self-check screenshots or helper scripts) are
 *   relegated to the quiet secondary workspace files entry.
 * - When no explicit publication/delivery exists, falls back to `isPrimaryDeliverableOutput`
 *   (`role !== 'source'`) for backward compatibility.
 */
export function partitionChatDeliverableOutputs(
  taskId: string,
  outputs: readonly WorkspaceOutputRecord[],
  deliveries: readonly DeliveryRecord[],
): {
  primaryOutputs: WorkspaceOutputRecord[];
  secondaryOutputs: WorkspaceOutputRecord[];
} {
  const activeOutputDeliveries = deliveries.filter(
    item =>
      item.kind === 'output' &&
      item.ref?.refType === 'output' &&
      (item.status === 'delivered' || item.status === 'draft'),
  );
  const hasExplicitDeliverable =
    outputs.some(item => item.sourceKind === 'explicit') || activeOutputDeliveries.length > 0;

  const primaryOutputs: WorkspaceOutputRecord[] = [];
  const secondaryOutputs: WorkspaceOutputRecord[] = [];

  for (const output of outputs) {
    if (hasExplicitDeliverable) {
      if (output.sourceKind === 'explicit' || outputDelivery(taskId, output, activeOutputDeliveries) !== undefined) {
        primaryOutputs.push(output);
      } else {
        secondaryOutputs.push(output);
      }
    } else if (isPrimaryDeliverableOutput(output)) {
      primaryOutputs.push(output);
    } else {
      secondaryOutputs.push(output);
    }
  }

  return { primaryOutputs, secondaryOutputs };
}

export function isRunningSandboxCommand(
  cmd: Pick<WorkspaceCommandEntry, 'state' | 'finishedAt' | 'exitCode'>,
): boolean {
  return cmd.state === 'dispatched' && cmd.finishedAt == null && cmd.exitCode == null;
}

export function mergeWorkspaceCommands(
  detailCommands: readonly BackendComponents['schemas']['AgentSandboxCommand'][] | undefined,
  liveCommands: readonly BackendComponents['schemas']['AgentSandboxCommand'][] | undefined,
): WorkspaceCommandEntry[] {
  function isTerminalCommand(cmd: WorkspaceCommandEntry): boolean {
    return !isRunningSandboxCommand(cmd);
  }

  function mergeCommand(
    existing: WorkspaceCommandEntry | undefined,
    incoming: WorkspaceCommandEntry,
  ): WorkspaceCommandEntry {
    if (!existing) return incoming;
    const existingTerminal = isTerminalCommand(existing);
    const incomingTerminal = isTerminalCommand(incoming);
    // Never downgrade a terminal command (succeeded/failed/unknown) back to a stale dispatched event.
    if (existingTerminal && !incomingTerminal) return existing;
    if (!existingTerminal && incomingTerminal) return incoming;
    return {
      ...existing,
      ...incoming,
      command: incoming.command || existing.command,
      stdout: incoming.stdout || existing.stdout,
      stderr: incoming.stderr || existing.stderr,
      durationMs: incoming.durationMs ?? existing.durationMs,
      startedAt: incoming.startedAt ?? existing.startedAt,
      finishedAt: incoming.finishedAt ?? existing.finishedAt,
      exitCode: incoming.exitCode ?? existing.exitCode,
    };
  }

  const commandMap = new Map<string, WorkspaceCommandEntry>();
  for (const cmd of [...(detailCommands ?? []), ...(liveCommands ?? [])]) {
    const entry: WorkspaceCommandEntry = {
      callId: cmd.callId,
      command: cmd.command ?? '',
      state: cmd.state,
      exitCode: cmd.exitCode,
      stdout: cmd.stdout,
      stderr: cmd.stderr,
      truncated: cmd.truncated,
      durationMs: cmd.durationMs,
      startedAt: cmd.startedAt,
      finishedAt: cmd.finishedAt,
    };
    commandMap.set(cmd.callId, mergeCommand(commandMap.get(cmd.callId), entry));
  }
  return [...commandMap.values()];
}

export function buildWorkspaceTaskData(task: PersonalTask, workspace?: TaskWorkspaceApiData | null): WorkspaceTaskData {
  const detail = workspace?.taskId === task.id && workspace.goalRevision === task.goalRevision ? workspace : undefined;
  const materials = task.materials ?? [];
  const proposals = task.proposals ?? [];
  const deliveries = task.deliveries ?? [];
  const allOutputs = mergeWorkspaceOutputs(task.workspaceOutputs ?? [], detail?.outputs ?? []).map(
    (raw): WorkspaceOutputItem => {
      const deliveryStatus = outputDelivery(task.id, raw, deliveries)?.status;
      return {
        id: raw.id,
        taskId: task.id,
        relativePath: raw.relativePath,
        workspacePath: raw.workspacePath,
        fileName: raw.fileName || fileNameFromPath(raw.relativePath),
        role: raw.role,
        contentType: raw.contentType,
        size: raw.size,
        sha256: raw.sha256,
        assetId: raw.assetId,
        sourceKind: raw.sourceKind,
        version: raw.version,
        parentOutputId: raw.parentOutputId,
        deliveryStatus,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      };
    },
  );

  // All scanned/published workspace items stay in the file tree (for "文件与终端");
  // primary deliverables appear in the "产物" tab with formal delivered outputs first and drafts clearly separated.
  const outputs = allOutputs.filter(isPrimaryDeliverableOutput).sort((a, b) => {
    const rank = (item: WorkspaceOutputItem) => {
      if (item.deliveryStatus === 'draft') return 3;
      if (item.sourceKind === 'explicit') return 0;
      if (item.role === 'output') return 1;
      return 2;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.relativePath.localeCompare(b.relativePath);
  });

  // Input assets
  const inputAssetMap = new Map<string, WorkspaceInputAssetItem>();
  for (const asset of [...(task.inputAssets ?? []), ...(detail?.inputAssets ?? [])]) {
    inputAssetMap.set(asset.assetId, {
      assetId: asset.assetId,
      fileName: asset.fileName,
      contentType: asset.contentType,
      size: asset.size,
      sha256: asset.sha256,
      sandboxPath: asset.sandboxPath,
    });
  }
  const inputAssets = [...inputAssetMap.values()];

  // Workspace files tree (combine detail.files + inputAssets + allOutputs including scratch scripts)
  const fileMap = new Map<string, WorkspaceFileEntry>();
  for (const input of inputAssets) {
    const path = input.sandboxPath || `inputs/files/${input.fileName}`;
    fileMap.set(path, {
      path,
      area: 'inputs',
      fileName: input.fileName,
      size: input.size,
      contentType: input.contentType,
      assetId: input.assetId,
      sha256: input.sha256,
      role: 'input',
    });
  }
  for (const file of detail?.files ?? []) {
    const path = file.relativePath || file.workspacePath;
    fileMap.set(path, {
      path,
      area: areaOfPath(path, file.role),
      fileName: file.fileName || fileNameFromPath(path),
      size: file.size,
      contentType: file.contentType,
      assetId: file.assetId,
      role: file.role,
    });
  }
  for (const output of allOutputs) {
    const path = output.relativePath || output.workspacePath;
    fileMap.set(path, {
      path,
      area: areaOfPath(path, output.role),
      fileName: output.fileName,
      size: output.size,
      contentType: output.contentType,
      assetId: output.assetId,
      sha256: output.sha256,
      role: output.role,
    });
  }
  const files = [...fileMap.values()].sort((a, b) => a.path.localeCompare(b.path));

  // Terminal commands: merge detail.commands + live sandboxCommands without downgrading terminal states
  const commands = mergeWorkspaceCommands(detail?.commands, task.sandboxCommands);

  const sandboxRaw = detail?.sandbox ?? task.sandbox;
  return {
    taskId: task.id ?? '',
    goal: task.goal ?? '',
    status: task.status,
    sandbox: sandboxRaw
      ? {
          status: sandboxRaw.status,
          allowInternet: sandboxRaw.allowInternet,
          idleUntil: sandboxRaw.idleUntil,
          resumable: sandboxRaw.resumable,
        }
      : undefined,
    outputs,
    deliveries,
    sourceRef: task.sourceRef ?? null,
    inputAssets,
    materials: materials.map(material => ({
      id: material.id,
      title: material.title,
      documentId: material.documentId,
      captureId: material.captureId,
      externalSource: material.externalSource,
      revision: material.revision,
      characters: material.characters,
      byteSize: material.byteSize,
      card: material.card,
    })),
    proposals,
    delegatedTasks: task.delegatedTasks ?? [],
    files,
    commands,
    rawTask: task,
  };
}

export function taskHasWorkspaceContent(data: WorkspaceTaskData): boolean {
  const docProposals = data.proposals.filter(item => item.kind === 'document_edit' || item.kind === 'document_create');
  return (
    data.outputs.length > 0 ||
    docProposals.length > 0 ||
    (data.delegatedTasks?.length ?? 0) > 0 ||
    data.inputAssets.length > 0 ||
    data.commands.length > 0 ||
    data.files.length > 0 ||
    (data.sandbox !== undefined && data.sandbox.status !== 'not_started')
  );
}

export function countWorkspaceItems(data: WorkspaceTaskData | null): number {
  if (!data) return 0;
  const docProposals = data.proposals.filter(item => item.kind === 'document_edit' || item.kind === 'document_create');
  return data.outputs.length + docProposals.length;
}

export interface CanvasToggleSummary {
  kind: 'outputs' | 'review' | 'files' | 'subagents';
  label: '产物' | '审阅' | '文件' | '子任务';
  paneTitle: '产物预览' | '变更审阅' | '文件与终端' | '子任务';
  count: number;
  defaultTab: WorkspaceTab;
  defaultProposalId?: string | undefined;
  runningSubagents?: boolean | undefined;
}

export function resolveCanvasToggleSummary(
  data: WorkspaceTaskData | null,
  activeReviewProposalId: string | null,
): CanvasToggleSummary | null {
  const docProposals =
    data?.proposals.filter(item => item.kind === 'document_edit' || item.kind === 'document_create') ?? [];
  const outputsCount = data?.outputs.length ?? 0;
  const delegatedTasks = data?.delegatedTasks ?? [];
  const delegatedCount = delegatedTasks.length;
  const filesCount = data?.files.length ?? 0;
  const commandsCount = data?.commands.length ?? 0;

  if (activeReviewProposalId) {
    return {
      kind: 'review',
      label: '审阅',
      paneTitle: '变更审阅',
      count: Math.max(docProposals.length, 1),
      defaultTab: 'outputs',
      defaultProposalId: activeReviewProposalId,
    };
  }
  if (!data || !taskHasWorkspaceContent(data)) return null;

  if (outputsCount > 0) {
    return {
      kind: 'outputs',
      label: '产物',
      paneTitle: '产物预览',
      count: outputsCount + docProposals.length,
      defaultTab: 'outputs',
    };
  }
  if (docProposals.length > 0) {
    const preferred = docProposals.find(item => item.status === 'pending') ?? docProposals[0];
    return {
      kind: 'review',
      label: '审阅',
      paneTitle: '变更审阅',
      count: docProposals.length,
      defaultTab: 'outputs',
      defaultProposalId: preferred?.id,
    };
  }
  if (delegatedCount > 0) {
    return {
      kind: 'subagents',
      label: '子任务',
      paneTitle: '子任务',
      count: delegatedCount,
      defaultTab: 'subagents',
      runningSubagents: delegatedTasks.some(item => item.status === 'running'),
    };
  }

  return {
    kind: 'files',
    label: '文件',
    paneTitle: '文件与终端',
    count: filesCount > 0 ? filesCount : commandsCount,
    defaultTab: filesCount > 0 ? 'files' : commandsCount > 0 ? 'terminal' : 'files',
  };
}
