import createClient from 'openapi-fetch';
import type { paths } from './backend-schema.js';

/** Java API has its own generated schema; legacy Nest callers remain separate during migration. */
export function createBackendClient(baseUrl: string, fetch?: typeof globalThis.fetch) {
  const origin = new URL(baseUrl);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash
  ) {
    throw new Error('Invalid backend URL.');
  }
  return fetch === undefined ? createClient<paths>({ baseUrl }) : createClient<paths>({ baseUrl, fetch });
}

export class BackendApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly desc: string,
  ) {
    super(desc);
    this.name = 'BackendApiError';
  }
}

type EnvelopeData<T> = T extends { data: infer D } ? D : never;

/** Only JSON business responses use this helper. Binary downloads retain their original response/body. */
export function backendData<T>(result: { data?: T; error?: unknown; response: Response }): EnvelopeData<T> {
  const body: unknown = result.response.ok ? result.data : result.error;
  if (
    typeof body !== 'object' ||
    body === null ||
    !('code' in body) ||
    !('desc' in body) ||
    !('data' in body) ||
    typeof body.code !== 'string' ||
    typeof body.desc !== 'string'
  ) {
    throw new BackendApiError(result.response.status, 'invalid_response', '服务器响应格式无效。');
  }
  if (!result.response.ok || body.code !== 'success') {
    throw new BackendApiError(result.response.status, body.code, body.desc);
  }
  return body.data as EnvelopeData<T>;
}
