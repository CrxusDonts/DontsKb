import type { BackendComponents } from '@dontskb/api-client';
import type { PersonalTask } from '../runtime/task-stream';
import type {
  WorkspaceCommandEntry,
  WorkspaceFileEntry,
  WorkspaceInputAssetItem,
  WorkspaceOutputItem,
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

export function buildWorkspaceTaskData(task: PersonalTask, detail?: TaskWorkspaceApiData | null): WorkspaceTaskData {
  const materials = task.materials ?? [];
  const proposals = task.proposals ?? [];
  const outputMap = new Map<string, WorkspaceOutputItem>();

  const ingestOutput = (raw: BackendComponents['schemas']['AgentWorkspaceOutput']) => {
    outputMap.set(raw.relativePath, {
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
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    });
  };

  for (const item of task.workspaceOutputs ?? []) ingestOutput(item);
  for (const item of detail?.outputs ?? []) ingestOutput(item);

  // All scanned/published workspace items stay in the file tree (for "文件与终端");
  // only primary deliverables appear in the "产物" tab.
  const allOutputs = [...outputMap.values()];
  const outputs = allOutputs.filter(isPrimaryDeliverableOutput).sort((a, b) => {
    const rank = (item: WorkspaceOutputItem) => (item.sourceKind === 'explicit' ? 0 : item.role === 'output' ? 1 : 2);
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

  function isTerminalCommand(cmd: WorkspaceCommandEntry): boolean {
    return cmd.state !== 'dispatched' || cmd.finishedAt != null || cmd.exitCode != null;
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

  // Terminal commands: merge detail.commands + live sandboxCommands without downgrading terminal states
  const commandMap = new Map<string, WorkspaceCommandEntry>();
  for (const cmd of [...(detail?.commands ?? []), ...(task.sandboxCommands ?? [])]) {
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
  const commands = [...commandMap.values()];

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
    files,
    commands,
  };
}

export function taskHasWorkspaceContent(data: WorkspaceTaskData): boolean {
  const docProposals = data.proposals.filter(item => item.kind === 'document_edit' || item.kind === 'document_create');
  return (
    data.outputs.length > 0 ||
    docProposals.length > 0 ||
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

export function computeAutoOpenSignature(tasks: WorkspaceTaskData[]): string | null {
  const parts: string[] = [];
  for (const task of tasks) {
    if (task.outputs.length > 0 || task.inputAssets.length > 0) {
      parts.push(
        `${task.taskId}:o=${task.outputs.map(o => `${o.id}:${o.sha256}`).join(',')}:i=${task.inputAssets.map(i => i.assetId).join(',')}`,
      );
    }
  }
  return parts.length > 0 ? parts.join('|') : null;
}
