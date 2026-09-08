import type { createApiClient } from '@dontskb/api-client';
import type { SessionManager } from './session.js';
export type ApiClient = ReturnType<typeof createApiClient>;
export type RequestOptions = { signal?: AbortSignal; retry?: 'safe' | 'never' | 'idempotent' };
export type ApiResult<T> = { data?: T; error?: unknown; response: Response };
export interface SdkContext {
  baseUrl: string;
  session: SessionManager;
  call<T>(operation: (api: ApiClient) => Promise<ApiResult<T>>, options?: RequestOptions): Promise<T>;
  objectFetch: typeof globalThis.fetch;
  timeoutMs: number;
}
