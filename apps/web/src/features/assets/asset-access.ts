import { backendData, createBackendClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';
import { authenticatedFetch, authSession } from '../auth/auth-client';
import type { AuthEvent } from '../auth/auth-session';

interface AssetAccessDependencies {
  apiClient: ReturnType<typeof createBackendClient>;
  fetch: typeof fetch;
  origin: string;
  subscribe: (listener: (event: AuthEvent) => void) => () => void;
}
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);

/** Java uses authenticated same-server bytes; no application credentials enter an object-storage URL. */
export function createAssetAccess(deps: AssetAccessDependencies) {
  let generation = new AbortController();
  let blocked = false;
  const unsubscribe = deps.subscribe(event => {
    if (event === 'signed-in') {
      blocked = false;
      return;
    }
    blocked = true;
    generation.abort();
    generation = new AbortController();
  });
  const scope = (signal?: AbortSignal) => {
    if (blocked) throw new DOMException('登录已结束，请重新登录。', 'AbortError');
    return signal === undefined ? generation.signal : AbortSignal.any([generation.signal, signal]);
  };
  const load = async (assetId: string, callerSignal: AbortSignal): Promise<Blob> => {
    const signal = scope(callerSignal);
    signal.throwIfAborted();
    const url = new URL(`/api/v1/assets/${encodeURIComponent(assetId)}/content`, deps.origin).href;
    const response = await deps.fetch(url, { signal, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error('无法加载文件，请重试。');
    }
    const bytes = await response.blob();
    signal.throwIfAborted();
    return bytes;
  };
  return {
    scope,
    load,
    async probe(assetId: string, callerSignal: AbortSignal) {
      const scoped = scope(callerSignal);
      const deadline = new AbortController();
      const timeout = setTimeout(() => deadline.abort(), 15000);
      const signal = AbortSignal.any([scoped, deadline.signal]);
      const wait = <T>(promise: Promise<T>): Promise<T> =>
        new Promise((resolve, reject) => {
          if (signal.aborted) {
            reject(new DOMException('读取已中止。', 'AbortError'));
            return;
          }
          const abort = () => reject(new DOMException('读取已中止。', 'AbortError'));
          signal.addEventListener('abort', abort, { once: true });
          promise.then(
            value => {
              signal.removeEventListener('abort', abort);
              resolve(value);
            },
            error => {
              signal.removeEventListener('abort', abort);
              reject(error);
            },
          );
        });
      try {
        signal.throwIfAborted();
        const url = new URL(`/api/v1/assets/${encodeURIComponent(assetId)}/content`, deps.origin).href;
        const response = await wait(
          deps.fetch(url, { signal, cache: 'no-store', credentials: 'omit', redirect: 'error' }),
        );
        if (!response.ok) {
          void response.body?.cancel();
          throw new Error('无法读取文件，请重试。');
        }
        const reader = response.body?.getReader();
        let empty = true;
        if (reader) {
          try {
            for (;;) {
              const first = await wait(reader.read());
              if (first.done) break;
              if (first.value.byteLength > 0) {
                empty = false;
                break;
              }
            }
          } finally {
            void reader.cancel().catch(() => {});
          }
        }
        if (empty) {
          const metadata = backendData(
            await wait(deps.apiClient.GET('/api/v1/assets/{id}', { params: { path: { id: assetId } }, signal })),
          );
          if (metadata.size !== 0) throw new Error('文件内容不完整，请重试。');
        }
        signal.throwIfAborted();
      } finally {
        clearTimeout(timeout);
      }
    },
    dispose() {
      blocked = true;
      generation.abort();
      unsubscribe();
    },
    async imageSource(assetId: string, callerSignal: AbortSignal, _refresh = false): Promise<Blob> {
      const signal = scope(callerSignal);
      const metadata = backendData(
        await deps.apiClient.GET('/api/v1/assets/{id}', { params: { path: { id: assetId } }, signal }),
      );
      if (!imageTypes.has(metadata.contentType)) throw new Error('该附件不是受支持的图片类型。');
      const bytes = await load(assetId, signal);
      // The download stays octet-stream. A separate, metadata-checked image Blob is local to its NodeView.
      return new Blob([await bytes.arrayBuffer()], { type: metadata.contentType });
    },
  };
}
export const assetAccess = createAssetAccess({
  apiClient: createBackendClient(getPlatform().apiOrigin, authenticatedFetch),
  fetch: authenticatedFetch,
  origin: getPlatform().apiOrigin,
  subscribe: authSession.subscribe,
});
