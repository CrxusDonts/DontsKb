import { type components, createApiClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';
import { authenticatedFetch, authSession } from '../auth/auth-client';
import type { AuthEvent } from '../auth/auth-session';

type ApiClient = ReturnType<typeof createApiClient>;
type Grant = components['schemas']['AssetAccessDto'];
interface Cached<T> {
  value: T;
  expiresAt: number;
}
interface Entry<T> {
  controller: AbortController;
  pending: Promise<Cached<T>>;
  consumers: number;
  result?: Cached<T>;
}

// Consumers share requests, but cancelling one image must not cancel another.
// The last departing consumer aborts the transport and removes its pending entry.
function requestCache<K, V>(now: () => number) {
  const entries = new Map<K, Entry<V>>();
  return {
    clear() {
      for (const entry of entries.values()) entry.controller.abort();
      entries.clear();
    },
    invalidate(key: K) {
      entries.delete(key);
    },
    get(key: K, signal: AbortSignal, load: (signal: AbortSignal) => Promise<Cached<V>>): Promise<V> {
      signal.throwIfAborted();
      let entry = entries.get(key);
      if (entry?.result !== undefined && entry.result.expiresAt > now()) return Promise.resolve(entry.result.value);
      if (entry?.result !== undefined || entry?.controller.signal.aborted) {
        entries.delete(key);
        entry = undefined;
      }
      if (entry === undefined) {
        const controller = new AbortController();
        const created: Entry<V> = {
          controller,
          consumers: 0,
          pending: Promise.resolve().then(() => load(controller.signal)),
        };
        created.pending = created.pending.then(result => {
          controller.signal.throwIfAborted();
          created.result = result;
          return result;
        });
        entry = created;
        // Bound retained grants for long writing sessions. In-flight evictions
        // remain owned by their consumers and are still fenced by auth signal.
        if (entries.size >= 256) entries.delete(entries.keys().next().value!);
        entries.set(key, entry);
      }
      const current = entry;
      current.consumers++;
      return new Promise<V>((resolve, reject) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          signal.removeEventListener('abort', abort);
          current.consumers--;
          if (current.consumers === 0 && current.result === undefined) {
            current.controller.abort();
            if (entries.get(key) === current) entries.delete(key);
          }
        };
        const abort = () => {
          finish();
          reject(signal.reason);
        };
        signal.addEventListener('abort', abort, { once: true });
        current.pending.then(
          ({ value }) => {
            if (signal.aborted) {
              abort();
              return;
            }
            finish();
            resolve(value);
          },
          (error: unknown) => {
            finish();
            reject(error);
          },
        );
      });
    },
  };
}

class ContentStatusError extends Error {
  constructor(readonly status: number) {
    super('无法加载文件，请重试。');
  }
}
interface AssetAccessDependencies {
  apiClient: ApiClient;
  fetch: typeof fetch;
  rawFetch: typeof fetch;
  origin: string;
  now: () => number;
  subscribe: (listener: (event: AuthEvent) => void) => () => void;
}

export function createAssetAccess(deps: AssetAccessDependencies) {
  const capabilities = requestCache<ApiClient, boolean>(deps.now);
  const grants = requestCache<string, Grant>(deps.now);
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
    capabilities.clear();
    grants.clear();
  });
  const scope = (signal?: AbortSignal) => {
    if (blocked) throw new DOMException('登录已结束，请重新登录。', 'AbortError');
    return signal === undefined ? generation.signal : AbortSignal.any([generation.signal, signal]);
  };
  const access = (assetId: string, signal: AbortSignal) => {
    const epoch = generation.signal;
    return grants.get(assetId, signal, async requestSignal => {
      const combined = AbortSignal.any([epoch, requestSignal]);
      combined.throwIfAborted();
      try {
        const { data, response } = await deps.apiClient.POST('/api/v1/assets/access', {
          body: { assetIds: [assetId] },
          signal: combined,
        });
        combined.throwIfAborted();
        const grant = data?.assets.find(asset => asset.id === assetId);
        if (grant === undefined) throw new ContentStatusError(response.status);
        const expiresAt = Date.parse(grant.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt <= deps.now()) throw new Error();
        return { value: grant, expiresAt: expiresAt - 10_000 };
      } catch {
        combined.throwIfAborted();
        throw new Error('无法加载文件，请重试。');
      }
    });
  };
  return {
    scope,
    dispose() {
      blocked = true;
      generation.abort();
      capabilities.clear();
      grants.clear();
      unsubscribe();
    },
    async capability(apiClient: ApiClient, signal: AbortSignal) {
      const epoch = generation.signal;
      return capabilities.get(apiClient, signal, async requestSignal => {
        const combined = AbortSignal.any([epoch, requestSignal]);
        combined.throwIfAborted();
        const { data } = await apiClient.GET('/api/v1/assets/config', { signal: combined });
        combined.throwIfAborted();
        if (data === undefined) throw new Error('文件上传失败，请重试。');
        return { value: data.directUpload, expiresAt: Infinity };
      });
    },
    async imageSource(assetId: string, callerSignal: AbortSignal, refresh = false): Promise<string | Blob> {
      const signal = scope(callerSignal);
      if (refresh) grants.invalidate(assetId);
      const grant = await access(assetId, signal);
      signal.throwIfAborted();
      let url: URL;
      try {
        url = new URL(grant.url, deps.origin);
      } catch {
        throw new Error('无法加载文件，请重试。');
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new Error('无法加载文件，请重试。');
      // Native anonymous images omit credentials only across origins. Keep local
      // endpoints and other same-origin grants on the controlled fetch path.
      if (url.origin === deps.origin) return this.load(assetId, signal);
      return url.href;
    },
    async load(assetId: string, callerSignal: AbortSignal): Promise<Blob> {
      const signal = scope(callerSignal);
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        const grant = await access(assetId, signal);
        signal.throwIfAborted();
        try {
          const url = new URL(grant.url, deps.origin);
          const localPath = `/api/v1/assets/${encodeURIComponent(assetId)}/content`;
          const local = grant.url === localPath && url.origin === deps.origin;
          if (!local && (!['http:', 'https:'].includes(url.protocol) || url.username || url.password))
            throw new Error('无法加载文件，请重试。');
          const response = local
            ? await deps.fetch(localPath, { signal })
            : await deps.rawFetch(url.href, { signal, credentials: 'omit', redirect: 'error', cache: 'no-store' });
          if (!response.ok) {
            void response.body?.cancel().catch(() => {});
            throw new ContentStatusError(response.status);
          }
          const blob = await response.blob();
          signal.throwIfAborted();
          return blob;
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof DOMException && error.name === 'AbortError') throw error;
          grants.invalidate(assetId);
          if (attempt > 0 || (error instanceof ContentStatusError && error.status === 401))
            throw new Error('无法加载文件，请重试。');
        }
      }
      throw new Error('无法加载文件，请重试。');
    },
  };
}

// One listener for the application lifetime, never one per mounted editor.
export const assetAccess = createAssetAccess({
  apiClient: createApiClient(getPlatform().apiOrigin, authenticatedFetch),
  fetch: authenticatedFetch,
  rawFetch: (input, init) => getPlatform().fetch(input, init),
  origin: getPlatform().apiOrigin,
  now: Date.now,
  subscribe: authSession.subscribe,
});
