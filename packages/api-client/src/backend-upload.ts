import { BackendApiError, backendData, type createBackendClient } from './backend-client.js';
import type { components } from './backend-schema.js';

type Asset = components['schemas']['Asset'];
type UploadTicket = components['schemas']['AssetUploadTicket'];
export interface BackendAssetUploadInput {
  fileName: string;
  contentType: string;
  bytes: Blob;
}
export interface BackendAssetUploadOptions {
  signal?: AbortSignal;
  /** Identity of this file selection across retries, including a lost prepare response. */
  operationId?: string;
  resumeAssetId?: string;
  onUploadStarted?: (assetId: string) => Promise<void>;
  /** Raw transport only: must never inject application authentication or middleware. */
  fetch?: typeof globalThis.fetch;
}

/** Prepare JSON metadata, PUT immutable bytes directly to S3, then publish verified metadata. */
export async function uploadBackendAsset(
  client: ReturnType<typeof createBackendClient>,
  input: BackendAssetUploadInput,
  options: BackendAssetUploadOptions = {},
): Promise<Asset> {
  const signal = options.signal ?? new AbortController().signal;
  const check = () => signal.throwIfAborted();
  const checkSize = () => {
    if (input.bytes.size > 6 * 1024 * 1024) throw new Error('附件超过 6 MiB 上传上限。');
  };
  check();
  // Existing committed objects use the historical read limit, not today's new-upload budget.
  if (!options.resumeAssetId) checkSize();
  const digest = await crypto.subtle.digest('SHA-256', await input.bytes.arrayBuffer());
  check();
  const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  const verify = (asset: Asset) => {
    if (asset.fileName !== input.fileName || asset.size !== input.bytes.size || asset.sha256 !== sha256)
      throw new Error('已记录附件与当前文件不一致，请保留本机文件并重新上传。');
  };
  let ticket: UploadTicket | undefined;
  if (options.resumeAssetId) {
    const existing = await client.GET('/api/v1/assets/{id}', {
      params: { path: { id: options.resumeAssetId } },
      signal,
    });
    check();
    if (existing.response.status !== 404) {
      const asset = backendData(existing);
      verify(asset);
      return asset;
    }
    checkSize();
    const resumed = await client.GET('/api/v1/assets/uploads/{id}', {
      params: { path: { id: options.resumeAssetId } },
      signal,
    });
    if ([404, 409].includes(resumed.response.status)) check();
    else ticket = backendData(resumed);
  }
  if (!ticket) {
    checkSize();
    ticket = backendData(
      await client.POST('/api/v1/assets/uploads', {
        body: {
          operationId: options.operationId ?? crypto.randomUUID(),
          fileName: input.fileName,
          contentType: input.contentType || 'application/octet-stream',
          size: input.bytes.size,
          sha256,
        },
        signal,
      }),
    );
  }
  verify(ticket.asset);
  // A successful response already allocated a durable server ID. Retain it even if
  // cancellation arrived while the response body was being parsed; never send bytes after it.
  await options.onUploadStarted?.(ticket.asset.id);
  check();
  if (ticket.status === 'completed') return ticket.asset;
  if (ticket.method !== 'PUT' || !ticket.url)
    throw new BackendApiError(200, 'invalid_response', '服务器上传票据无效。');
  const uploadUrl = new URL(ticket.url);
  if (!['http:', 'https:'].includes(uploadUrl.protocol) || uploadUrl.username || uploadUrl.password)
    throw new BackendApiError(200, 'invalid_response', '服务器上传票据无效。');
  const headers = new Headers(ticket.headers);
  if (['authorization', 'cookie', 'host', 'content-length'].some(name => headers.has(name)))
    throw new BackendApiError(200, 'invalid_response', '服务器上传票据包含无效请求头。');
  const send = options.fetch ?? globalThis.fetch.bind(globalThis);
  const uploaded = await send(uploadUrl, {
    method: 'PUT',
    headers,
    body: input.bytes,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal,
  });
  check();
  // 412 means the immutable key already exists; only backend verification can accept it.
  if (!uploaded.ok && uploaded.status !== 412)
    throw new BackendApiError(uploaded.status, 'upload_failed', '附件直传失败，请保留本机文件并重试。');
  const asset = backendData(
    await client.POST('/api/v1/assets/uploads/{id}/complete', {
      params: { path: { id: ticket.asset.id } },
      signal,
    }),
  );
  check();
  verify(asset);
  return asset;
}
