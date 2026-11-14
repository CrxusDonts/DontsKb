import { BackendApiError } from '@dontskb/api-client';
export type ActionOutcome = 'acknowledged' | 'rejected' | 'unknown';
export function definitelyRejected(error: unknown) {
  return (
    error instanceof BackendApiError &&
    error.code !== 'invalid_response' &&
    ([400, 404, 409, 413].includes(error.status) ||
      ['agent_model_unavailable', 'agent_sandbox_unavailable'].includes(error.code))
  );
}
