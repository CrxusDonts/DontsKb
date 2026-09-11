export type AgentExecutionErrorCode =
  | 'persistence_failed'
  | 'model_failed'
  | 'model_budget_exceeded'
  | 'context_budget_exceeded';
export class AgentExecutionError extends Error {
  constructor(readonly code: AgentExecutionErrorCode) {
    super(code);
    this.name = 'AgentExecutionError';
  }
}
