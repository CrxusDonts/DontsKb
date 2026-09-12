export type AgentErrorCode =
  | 'INVALID_AGENT_REQUEST'
  | 'AGENT_UNAUTHORIZED'
  | 'AGENT_NOT_FOUND'
  | 'AGENT_CONFLICT';

export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidAgentRequestError extends AgentError {
  constructor(message: string) {
    super('INVALID_AGENT_REQUEST', message);
  }
}

export class AgentUnauthorizedError extends AgentError {
  constructor(message = 'The Agent session is no longer authorized') {
    super('AGENT_UNAUTHORIZED', message);
  }
}

export class AgentNotFoundError extends AgentError {
  constructor(message = 'Conversation not found') {
    super('AGENT_NOT_FOUND', message);
  }
}

export class AgentConflictError extends AgentError {
  constructor(message: string) {
    super('AGENT_CONFLICT', message);
  }
}
