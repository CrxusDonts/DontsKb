export type ObservationUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
export type AgentObservationStatus =
  | 'success'
  | 'failed'
  | 'cancelled'
  | 'waiting'
  | 'rejected'
  | 'expired'
  | 'conflict'
  | 'unknown';

export type AgentObservationErrorCode =
  | 'invalid_arguments'
  | 'not_found'
  | 'result_too_large'
  | 'access_denied'
  | 'content_invalid'
  | 'ambiguous_target'
  | 'proposal_state_conflict'
  | 'model_failed'
  | 'tool_failed'
  | 'context_failed'
  | 'write_failed'
  | 'revision_conflict'
  | 'cancelled'
  | 'timeout'
  | 'persistence_failed'
  | 'model_budget_exceeded'
  | 'context_budget_exceeded'
  | 'unknown';

/** Content is optional and filtered by the configured observer; never pass credentials or raw errors. */
export interface AgentObservationStart {
  kind: 'run' | 'turn' | 'context' | 'model' | 'tool' | 'application';
  traceName?: string;
  turnIndex?: number;
  modelCallIndex?: number;
  toolCallId?: string;
  proposalId?: string;
  input?: unknown;
  contextCount?: number;
  sources?: Array<{ kind: string; documentId?: string | undefined; revision?: number | undefined; truncated: boolean }>;
  view?: string;
  targetId?: string;
  /** Static application step name, never user text. */
  name: string;
  sessionId: string;
  runId: string;
  /** 32 lowercase hex characters; generated and persisted by the caller. */
  traceId: string;
  /** Optional preallocated 16 lowercase hex ID. */
  spanId?: string;
  parentSpanId?: string;
  /** A persisted previous execution span, linked rather than held open. */
  linkedSpan?: { traceId: string; spanId: string };
  model?: string;
  policyVersion?: string;
  relatedTraceId?: string;
  attempt?: number;
}

/** Derived from this run's own steps; never asserts completion the run did not verify. */
export type AgentRunOutcome = 'answered' | 'answered_with_failed_steps' | 'waiting_confirmation';

/** Failure evidence small enough to stay on the span even when content capture is disabled. */
export type AgentObservationErrorFacts = {
  issueCount?: number;
  issueCodes?: string[];
  expected?: number;
  provided?: number;
  repeatedFailures?: number;
};

export interface AgentObservationEnd {
  relatedTraceId?: string;
  input?: unknown;
  status: AgentObservationStatus;
  errorCode?: AgentObservationErrorCode;
  errorFacts?: AgentObservationErrorFacts;
  /** Run observations only. */
  outcome?: AgentRunOutcome;
  /** Final provider usage only; missing values remain unknown. */
  usage?: Partial<ObservationUsage>;
  firstTokenAt?: number;
  resultCharacters?: number;
  hasMore?: boolean;
  sources?: Array<{ kind: string; documentId?: string | undefined; revision?: number | undefined; truncated: boolean }>;
  output?: unknown;
  proposalId?: string;
}

export interface AgentObservation {
  readonly traceId: string;
  readonly spanId: string;
  /** Idempotent, nonthrowing; may be called on cancellation and normal completion. */
  end(result: AgentObservationEnd): void;
}

export interface AgentObserver {
  begin(input: AgentObservationStart): AgentObservation;
  /** Bounded best-effort flush. */
  shutdown(): Promise<void>;
}

export const noopAgentObserver: AgentObserver = {
  begin: input => ({ traceId: input.traceId, spanId: input.spanId ?? '', end: () => {} }),
  shutdown: async () => {},
};
