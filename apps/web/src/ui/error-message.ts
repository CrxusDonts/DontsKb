import { BackendApiError } from '@dontskb/api-client';

export function getErrorMessage(error: unknown, fallback: string, options?: { backendOnly?: boolean }): string {
  if (options?.backendOnly) {
    return error instanceof BackendApiError && error.desc.length > 0 ? error.desc : fallback;
  }
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

export function definitelyRejected(error: unknown): boolean {
  return (
    error instanceof BackendApiError &&
    error.code !== 'invalid_response' &&
    ([400, 404, 409, 413].includes(error.status) ||
      ['agent_model_unavailable', 'agent_sandbox_unavailable'].includes(error.code))
  );
}
