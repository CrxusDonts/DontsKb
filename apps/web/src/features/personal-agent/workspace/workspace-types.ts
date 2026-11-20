import type { BackendComponents } from '@dontskb/api-client';
import type { CodeArtifact } from '../code/code-artifact-api';

export type WorkspaceTab = 'outputs' | 'inputs' | 'files';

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
  title?: string | null | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  codeArtifact?: CodeArtifact | undefined;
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

export interface WorkspaceTaskData {
  taskId: string;
  goal: string;
  status: BackendComponents['schemas']['AgentTask']['status'];
  sandbox?: WorkspaceSandboxInfo | undefined;
  outputs: WorkspaceOutputItem[];
  inputAssets: WorkspaceInputAssetItem[];
  materials: WorkspaceMaterialItem[];
  proposals: WorkspaceProposalItem[];
  codeArtifacts: CodeArtifact[];
  files: WorkspaceFileEntry[];
  commands: WorkspaceCommandEntry[];
}

export type WorkspaceSelection =
  | { kind: 'output'; id: string }
  | { kind: 'proposal'; id: string }
  | { kind: 'file'; path: string };

export interface LoadedWorkspaceAsset {
  assetId: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256?: string | null | undefined;
}
