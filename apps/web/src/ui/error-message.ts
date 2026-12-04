import { BackendApiError } from '@dontskb/api-client';

export function getErrorMessage(error: unknown, fallback: string, options?: { backendOnly?: boolean }): string {
  if (options?.backendOnly) {
    return error instanceof BackendApiError && error.desc.length > 0 ? error.desc : fallback;
  }
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}
