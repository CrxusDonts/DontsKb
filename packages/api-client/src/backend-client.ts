import createClient from 'openapi-fetch';
import type { paths } from './backend-schema.js';

/** Client for the authoritative Java HTTP contract. */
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

export interface BackendEnvelope<T = unknown> {
  code: string;
  desc: string;
  data: T;
}

export const UPSTREAM_TIMEOUT_MESSAGE = '服务器响应超时，请稍后刷新确认结果后重试';

function isUpstreamTimeoutStatus(status: number): boolean {
  return status === 504 || status === 524;
}

function hasUpstreamTimeoutCode(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    !Array.isArray(body) &&
    'code' in body &&
    body.code === 'upstream_timeout'
  );
}

/** 校验后端 `{ code, desc, data }` 响应信封结构；格式无效时抛出 BackendApiError。 */
export function parseBackendEnvelope<T = unknown>(body: unknown, status = 200): BackendEnvelope<T> {
  if (
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    !('code' in body) ||
    !('desc' in body) ||
    !('data' in body) ||
    typeof body.code !== 'string' ||
    typeof body.desc !== 'string'
  ) {
    if (isUpstreamTimeoutStatus(status) || hasUpstreamTimeoutCode(body)) {
      throw new BackendApiError(status, 'upstream_timeout', UPSTREAM_TIMEOUT_MESSAGE);
    }
    throw new BackendApiError(status, 'invalid_response', '服务器响应格式无效。');
  }
  return body as BackendEnvelope<T>;
}

type EnvelopeData<T> = T extends { data: infer D } ? D : never;

/** 解包 JSON 响应；二进制下载保留原始响应体。 */
export function backendData<T>(result: { data?: T; error?: unknown; response: Response }): EnvelopeData<T> {
  const envelope = parseBackendEnvelope(result.response.ok ? result.data : result.error, result.response.status);
  if (envelope.code === 'upstream_timeout') {
    throw new BackendApiError(result.response.status, 'upstream_timeout', UPSTREAM_TIMEOUT_MESSAGE);
  }
  if (!result.response.ok || envelope.code !== 'success') {
    throw new BackendApiError(result.response.status, envelope.code, envelope.desc);
  }
  return envelope.data as EnvelopeData<T>;
}
