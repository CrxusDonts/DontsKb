import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { AgentError, type AgentErrorCode } from '../../application/agent-errors';

const statusByCode: Record<AgentErrorCode, number> = {
  INVALID_AGENT_REQUEST: 400,
  AGENT_UNAUTHORIZED: 401,
  AGENT_NOT_FOUND: 404,
  AGENT_CONFLICT: 409,
};

const titleByCode: Record<AgentErrorCode, string> = {
  INVALID_AGENT_REQUEST: 'Invalid Agent request',
  AGENT_UNAUTHORIZED: 'Agent authorization required',
  AGENT_NOT_FOUND: 'Agent resource not found',
  AGENT_CONFLICT: 'Agent operation conflict',
};

@Catch(AgentError)
export class AgentProblemDetailsFilter implements ExceptionFilter<AgentError> {
  catch(error: AgentError, host: ArgumentsHost): void {
    const status = statusByCode[error.code];
    host
      .switchToHttp()
      .getResponse<{ status(code: number): { type(value: string): { json(value: object): void } } }>()
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/${error.code.toLowerCase().replaceAll('_', '-')}`,
        title: titleByCode[error.code],
        status,
        code: error.code,
        detail: error.message,
      });
  }
}
