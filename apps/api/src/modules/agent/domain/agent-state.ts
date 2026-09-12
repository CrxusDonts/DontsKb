export type AgentUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
export type AgentContext = {
  proposalId?: string;
  kind: 'document' | 'selection' | 'draft' | 'asset';
  documentId?: string | undefined;
  assetId?: string | undefined;
  sha256?: string | undefined;
  mimeType?: string | undefined;
  size?: number | undefined;
  parseStatus?: 'text' | 'image' | 'reference' | undefined;
  title?: string | undefined;
  text?: string | undefined;
  blockIds?: string[] | undefined;
  baseRevision?: number | undefined;
  content?: unknown;
};
export type RunStatus =
  | 'queued'
  | 'running'
  | 'waiting_confirmation'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';
export type AgentModelBinding = { connectionId: string; baseUrl: string; configurationHash: string };
export type AgentRun = {
  id: string;
  conversationId: string;
  clientOperationId: string;
  sessionId: string;
  status: RunStatus;
  modelId: string;
  modelBinding?: AgentModelBinding;
  networkEnabled: boolean;
  traceId: string;
  createdAt: string;
  errorCode?: string;
  leaseOwner: string;
  leaseExpiresAt: string;
  fencingToken: number;
  resumedFrom?: string;
  timeline?: Record<string, unknown>[];
  usage?: AgentUsage;
};
export type AgentMessage = {
  id: string;
  runId: string;
  role: 'user' | 'assistant';
  text: string;
  contexts: AgentContext[];
  createdAt: string;
};
export type AgentProposal = {
  action?: 'content' | 'create' | 'move' | 'trash' | 'restore';
  id: string;
  runId: string;
  documentId: string;
  baseRevision: number;
  digest: string;
  summary: string;
  request: unknown;
  preview: unknown;
  status: 'pending' | 'executing' | 'applied' | 'rejected' | 'conflict' | 'expired';
  expiresAt: string;
  receipt?: unknown;
  /** Internal idempotency binding for the first confirm/reject request. */
  decisionOperationId?: string;
  decisionHash?: string;
};
export type Conversation = { id: string; title: string; archived: boolean; createdAt: string; updatedAt: string };
export type AgentState = {
  schemaVersion: 1;
  conversation: Conversation;
  messages: AgentMessage[];
  runs: AgentRun[];
  proposals: AgentProposal[];
  sequence: number;
  checkpoints: Record<string, unknown[]>;
};
export type AgentEvent = {
  schemaVersion: 1;
  conversationId: string;
  runId: string | null;
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
};
export function isActive(status: RunStatus) {
  return status === 'running' || status === 'waiting_confirmation';
}
