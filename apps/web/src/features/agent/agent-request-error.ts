type ProblemDetails = {
  status?: unknown;
  code?: unknown;
  detail?: unknown;
  title?: unknown;
};

export class AgentRequestError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, problem: ProblemDetails = {}) {
    super(message);
    this.name = 'AgentRequestError';
    if (typeof problem.status === 'number') this.status = problem.status;
    if (typeof problem.code === 'string') this.code = problem.code;
  }
}

export function agentRequestError(error: unknown): AgentRequestError {
  const problem = typeof error === 'object' && error !== null ? (error as ProblemDetails) : {};
  const message =
    typeof problem.detail === 'string'
      ? problem.detail
      : typeof problem.title === 'string'
        ? problem.title
        : '操作失败，请检查连接或配置后重试';
  return new AgentRequestError(message, problem);
}
