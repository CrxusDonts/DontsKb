export type AgentUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
export type AgentSelectionRange = { blockId: string; from: number; to: number; selectedText: string };
export type AgentInteraction = {
  mode: 'auto' | 'ask' | 'edit' | 'research';
  editUnavailableReason?: string;
  documentId?: string;
  baseRevision?: number;
  selectionRanges?: AgentSelectionRange[] | undefined;
};
export type AgentQuestion = { id: string; prompt: string; options?: { id: string; label: string }[] | undefined };
export type AgentContext = {
  selectionRanges?: AgentSelectionRange[] | undefined;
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
  interaction?: AgentInteraction;
  toolScope?: 'capture_enrichment';
  id: string;
  taskId: string;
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
  modelRequests?: number;
  toolCalls?: number;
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
  /** Stable first-decision identity, exposed for reconciliation; the hash remains internal. */
  decisionOperationId?: string;
  decisionHash?: string;
};
export type AgentTaskStatus =
  | 'active'
  | 'waiting_input'
  | 'waiting_confirmation'
  | 'completed'
  | 'blocked'
  | 'cancelled';
export type AgentTaskBlocker = {
  code: 'revision_conflict';
  needsNewInteraction: true;
  documentId: string;
  expectedRevision: number;
  baselineRevision: number;
};
export type AgentTask = {
  question?: AgentQuestion;
  id: string;
  /** Latest admitted Run; requestMessageId continues to identify the initial request. */
  runId: string;
  requestMessageId: string;
  goal: string;
  goalRevision: number;
  delivery: 'answer' | 'proposal' | 'applied_change';
  structured: boolean;
  criteria: string[];
  progress: {
    id: string;
    label: string;
    status: 'pending' | 'in_progress' | 'completed' | 'blocked';
    detail?: string;
  }[];
  status: AgentTaskStatus;
  result?: {
    goalRevision: number;
    summary: string;
    satisfiedCriteria: string[];
    unmetCriteria: string[];
    proposalIds: string[];
  };
  check?: {
    goalRevision: number;
    boundaryKey: string;
    blocker?: AgentTaskBlocker;
    hasFinalDelivery?: boolean;
    status: 'satisfied' | 'incomplete' | 'unknown';
    feedback?: string;
    checkedAt: string;
  };
  modelRequests: number;
  toolCalls: number;
  repairCount: number;
  createdAt: string;
  updatedAt: string;
};
export type AgentTaskArtifact = {
  id: string;
  taskId: string;
  revision: number;
  kind: 'evidence' | 'note' | 'draft';
  title: string;
  content?: string;
  size: number;
  source?: { documentId?: string; revision?: number; url?: string; contextId?: string };
  createdAt: string;
};
export type AgentTaskArtifactContent = AgentTaskArtifact & { content: string };
export type ConversationPurpose = 'chat' | 'blog_metadata' | 'capture_enrichment';
export type ConversationGroup = 'chat' | 'tasks';
export type Conversation = {
  id: string;
  title: string;
  purpose?: ConversationPurpose;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};
export type AgentState = {
  schemaVersion: 1;
  conversation: Conversation;
  messages: AgentMessage[];
  runs: AgentRun[];
  proposals: AgentProposal[];
  tasks: AgentTask[];
  artifacts: AgentTaskArtifact[];
  sequence: number;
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

/** Editing authority is an application-bound saved target, independent of the chosen work method. */
export function hasAgentEditCapability(
  interaction: AgentInteraction | undefined,
): interaction is AgentInteraction & { documentId: string; baseRevision: number } {
  return Boolean(
    interaction &&
      (interaction.mode === 'edit' || interaction.mode === 'auto') &&
      interaction.documentId &&
      interaction.baseRevision !== undefined,
  );
}
