import { BackendApiError } from '@dontskb/api-client';
export type ActionOutcome = 'acknowledged' | 'rejected' | 'unknown';
export function definitelyRejected(error: unknown) {
  return (
    error instanceof BackendApiError &&
    error.code !== 'invalid_response' &&
    ([400, 404, 409, 413].includes(error.status) || error.code === 'agent_model_unavailable')
  );
}
