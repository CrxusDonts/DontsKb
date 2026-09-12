import type { components } from '@dontskb/api-client';
import type { SdkContext } from './context.js';
import { SdkError } from './errors.js';

export type AssetMetadata = components['schemas']['AssetResponseDto'];
export type AssetAccessBatch = components['schemas']['AssetAccessBatchDto'];
export type AssetUpload = { filename: string; mimeType: string; bytes: Uint8Array | Blob };
export type AssetOptions = { signal?: AbortSignal };
export type DiagramAssets = { source: AssetMetadata; preview: AssetMetadata };

function objectUrl(value: string): URL {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error();
    return url;
  } catch {
    throw new SdkError('invalid_input', 'Invalid object grant URL.');
  }
}
function validGrant(expiresAt: string) {
  if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) {
    throw new SdkError('invalid_input', 'Object grant has expired.');
  }
}
function snapshot(input: AssetUpload): AssetUpload {
  if (!input.filename || !input.mimeType || !(input.bytes instanceof Uint8Array || input.bytes instanceof Blob)) {
    throw new SdkError('invalid_input', 'An upload requires filename, MIME type and bytes.');
  }
  return { ...input, bytes: input.bytes instanceof Uint8Array ? new Uint8Array(input.bytes) : input.bytes.slice() };
}
async function pause(retryAfter: string | null, attempt: number, signal: AbortSignal): Promise<void> {
  let delay = 100 * 2 ** attempt + Math.random() * 100;
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    const requested = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(requested)) delay = Math.max(delay, requested);
  }
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new SdkError('abort', 'Object request was cancelled.'));
    };
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', abort);
        resolve();
      },
      Math.min(delay, 2_147_483_647),
    );
    signal.addEventListener('abort', abort, { once: true });
  });
}
export function createAssets(ctx: SdkContext) {
  async function scoped<T>(
    options: AssetOptions,
    operation: (signal: AbortSignal) => Promise<T>,
    uncertain: () => boolean = () => false,
  ): Promise<T> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), ctx.timeoutMs);
    const signal = AbortSignal.any([timeout.signal, ctx.session.signal, ...(options.signal ? [options.signal] : [])]);
    let abort: (() => void) | undefined;
    try {
      signal.throwIfAborted();
      const pending = operation(signal);
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => {
          const kind = uncertain() ? 'unknown_outcome' : timeout.signal.aborted ? 'timeout' : 'abort';
          queueMicrotask(() => reject(new SdkError(kind, 'Asset operation was cancelled.')));
        };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
      const result = await Promise.race([pending, cancelled]);
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (error instanceof SdkError && error.kind === 'unknown_outcome') throw error;
      if (signal.aborted)
        throw new SdkError(timeout.signal.aborted ? 'timeout' : 'abort', 'Asset operation was cancelled.');
      throw error;
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener('abort', abort);
    }
  }
  async function objectBytes(
    url: URL,
    init: RequestInit,
    signal: AbortSignal,
    expiresAt: string,
    conditionalPut = false,
  ): Promise<Uint8Array> {
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted();
      validGrant(expiresAt);
      try {
        const response = await ctx.objectFetch(url.href, {
          ...init,
          signal,
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        });
        if (conditionalPut && response.status === 412) {
          await response.body?.cancel();
          return new Uint8Array();
        }
        if (!response.ok) {
          await response.body?.cancel();
          if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            await pause(response.headers.get('retry-after'), attempt, signal);
            continue;
          }
          throw new SdkError('http', `Object request failed (HTTP ${response.status}).`, { status: response.status });
        }
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof SdkError) throw error;
        if (attempt === 2) throw new SdkError('transport', 'Object request failed.');
        await pause(null, attempt, signal);
      }
    }
    throw new SdkError('transport', 'Object request failed.');
  }
  async function upload(input: AssetUpload, options: AssetOptions = {}): Promise<AssetMetadata> {
    const stable = snapshot(input);
    let uncertainWrite = false;
    return scoped(
      options,
      async signal => {
        const blob =
          stable.bytes instanceof Blob
            ? stable.bytes.slice(0, stable.bytes.size, stable.mimeType)
            : new Blob([new Uint8Array(stable.bytes)], { type: stable.mimeType });
        const config = await ctx.call(api => api.GET('/api/v1/assets/config'), { signal, retry: 'safe' });
        if (!config.directUpload) {
          signal.throwIfAborted();
          uncertainWrite = true;
          return ctx.call(
            api =>
              api.POST('/api/v1/assets', {
                body: { file: '' },
                bodySerializer() {
                  const form = new FormData();
                  form.append('file', blob, stable.filename);
                  return form;
                },
              }),
            { signal, retry: 'never' },
          );
        }
        signal.throwIfAborted();
        uncertainWrite = true;
        const grant = await ctx.call(
          api =>
            api.POST('/api/v1/assets/uploads', {
              body: { filename: stable.filename, mimeType: stable.mimeType, size: blob.size },
            }),
          { signal, retry: 'never' },
        );
        uncertainWrite = false;
        const headers = new Headers(grant.headers);
        if (
          grant.method !== 'PUT' ||
          headers.has('authorization') ||
          headers.has('cookie') ||
          headers.has('proxy-authorization') ||
          headers.get('if-none-match') !== '*'
        ) {
          throw new SdkError('invalid_input', 'Invalid conditional object upload grant.');
        }
        await objectBytes(
          objectUrl(grant.uploadUrl),
          { method: 'PUT', headers, body: blob },
          signal,
          grant.expiresAt,
          true,
        );
        return ctx.call(
          api =>
            api.POST('/api/v1/assets/uploads/{id}/complete', {
              params: { path: { id: grant.assetId } },
            }),
          { signal, retry: 'idempotent' },
        );
      },
      () => uncertainWrite,
    );
  }
  async function download(assetId: string, options: AssetOptions = {}): Promise<Uint8Array> {
    return scoped(options, async signal => {
      const grants = await ctx.call(api => api.POST('/api/v1/assets/access', { body: { assetIds: [assetId] } }), {
        signal,
        retry: 'safe',
      });
      const grant = grants.assets.find(entry => entry.id === assetId);
      if (!grant) throw new SdkError('invalid_input', 'Asset access grant is missing.');
      validGrant(grant.expiresAt);
      if (grant.url === `/api/v1/assets/${encodeURIComponent(assetId)}/content`) {
        const bytes = await ctx.call(
          api => api.GET('/api/v1/assets/{id}/content', { params: { path: { id: assetId } }, parseAs: 'arrayBuffer' }),
          { signal, retry: 'safe' },
        );
        return new Uint8Array(bytes);
      }
      return objectBytes(objectUrl(grant.url), { method: 'GET' }, signal, grant.expiresAt);
    });
  }
  function createDiagramUpload(input: { source: AssetUpload; preview: AssetUpload }) {
    const sourceInput = snapshot(input.source);
    const previewInput = snapshot(input.preview);
    const sessionSignal = ctx.session.signal;
    let source: AssetMetadata | undefined;
    let preview: AssetMetadata | undefined;
    let running = false;
    return {
      async run(options: AssetOptions = {}): Promise<DiagramAssets> {
        if (sessionSignal.aborted || ctx.session.signal !== sessionSignal)
          throw new SdkError('session_required', 'Diagram upload belongs to a previous session.');
        if (running) throw new SdkError('invalid_input', 'Diagram upload is already running.');
        running = true;
        try {
          source ??= await upload(sourceInput, options);
          preview ??= await upload(previewInput, options);
          return { source: { ...source }, preview: { ...preview } };
        } finally {
          running = false;
        }
      },
    };
  }
  async function access(assetIds: string[], options: AssetOptions = {}): Promise<AssetAccessBatch> {
    return scoped(options, signal =>
      ctx.call(api => api.POST('/api/v1/assets/access', { body: { assetIds } }), { signal, retry: 'safe' }),
    );
  }
  return { upload, download, access, createDiagramUpload };
}
