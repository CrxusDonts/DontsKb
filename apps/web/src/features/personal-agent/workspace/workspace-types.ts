import type { BackendComponents } from '@dontskb/api-client';
import type { PersonalTask } from '../runtime/task-stream';

export type WorkspaceTab = 'outputs' | 'files' | 'subagents' | 'trace' | 'terminal';

export type ArtifactViewMode = 'preview' | 'source';

export interface WorkspaceOutputItem {
  id: string;
  taskId: string;
  relativePath: string;
  workspacePath: string;
  fileName: string;
  role: string;
  contentType: string;
  size: number;
  sha256: string;
  assetId: string;
  sourceKind?: string | null | undefined;
  version: number;
  parentOutputId?: string | null | undefined;
  deliveryStatus?: BackendComponents['schemas']['AgentDeliveryItem']['status'] | undefined;
  title?: string | null | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
}

export interface WorkspaceInputAssetItem {
  assetId: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  sandboxPath?: string | null | undefined;
}

export interface WorkspaceFileEntry {
  path: string;
  area: 'inputs' | 'outputs' | 'workspace';
  fileName: string;
  size: number;
  contentType?: string | null | undefined;
  assetId?: string | null | undefined;
  sha256?: string | null | undefined;
  role?: string | null | undefined;
}

export interface WorkspaceCommandEntry {
  callId: string;
  command: string;
  state: string;
  exitCode?: number | null | undefined;
  stdout: string;
  stderr: string;
  truncated?: boolean | undefined;
  durationMs?: number | null | undefined;
  startedAt?: string | null | undefined;
  finishedAt?: string | null | undefined;
}

export interface WorkspaceSandboxInfo {
  status: string;
  allowInternet?: boolean | undefined;
  idleUntil?: string | null | undefined;
  resumable?: boolean | undefined;
}

export interface WorkspaceMaterialItem {
  id: string;
  title: string;
  documentId?: string | null | undefined;
  captureId?: string | null | undefined;
  externalSource?: string | null | undefined;
  revision: number;
  characters: number;
  byteSize: number;
  card?: BackendComponents['schemas']['AgentMaterialCard'] | null | undefined;
}

export type WorkspaceProposalItem = BackendComponents['schemas']['AgentProposal'];

export type WorkspaceDelegatedTaskItem = BackendComponents['schemas']['AgentDelegatedTask'];

export interface WorkspaceTaskData {
  taskId: string;
  goal: string;
  status: BackendComponents['schemas']['AgentTask']['status'];
  sandbox?: WorkspaceSandboxInfo | undefined;
  outputs: WorkspaceOutputItem[];
  deliveries: BackendComponents['schemas']['AgentDeliveryItem'][];
  sourceRef?: BackendComponents['schemas']['AgentWorkRefSummary'] | null | undefined;
  inputAssets: WorkspaceInputAssetItem[];
  materials: WorkspaceMaterialItem[];
  proposals: WorkspaceProposalItem[];
  delegatedTasks?: WorkspaceDelegatedTaskItem[] | undefined;
  files: WorkspaceFileEntry[];
  commands: WorkspaceCommandEntry[];
  rawTask?: PersonalTask | undefined;
}

export type WorkspaceOutputSelection = {
  kind: 'output';
  taskId: string;
  id: string;
  version: number;
  sha256?: string | null | undefined;
};

export function selectWorkspaceOutput(
  taskId: string,
  output: Pick<WorkspaceOutputItem, 'id' | 'version' | 'sha256'>,
): WorkspaceOutputSelection {
  return { kind: 'output', taskId, id: output.id, version: output.version, sha256: output.sha256 };
}

export function matchesWorkspaceOutput(
  selection: WorkspaceOutputSelection,
  taskId: string,
  output: Pick<WorkspaceOutputItem, 'id' | 'version' | 'sha256'>,
) {
  return (
    selection.taskId === taskId &&
    selection.id === output.id &&
    (selection.version === 0 || selection.version === output.version) &&
    (!selection.sha256 || selection.sha256 === output.sha256)
  );
}

export type WorkspaceSelection =
  | WorkspaceOutputSelection
  | { kind: 'proposal'; id: string }
  | { kind: 'file'; path: string }
  | { kind: 'material'; id: string }
  | { kind: 'subagent'; taskId: string; childId: string };

export interface LoadedWorkspaceAsset {
  assetId: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256?: string | null | undefined;
}
