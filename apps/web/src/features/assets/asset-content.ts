import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { authenticatedFetch, authSession } from '../auth/auth-client';
import type { AuthEvent } from '../auth/auth-session';
import { assetAccess } from './asset-access';

export const DEFAULT_IMAGE_CACHE_LIMIT = 128;

export interface LoadedAssetResource {
  url: string;
  release: () => void;
  direct: boolean;
}

interface AssetContentDependencies {
  fetch: typeof fetch;
  access?: Pick<typeof assetAccess, 'load'> & {
    imageSource?: (assetId: string, signal: AbortSignal, refresh?: boolean) => Promise<string | Blob>;
  };
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  subscribe: (listener: (event: AuthEvent) => void) => () => void;
  /**
   * Account/session scope boundary (e.g. `authSession.sessionBoundary`).
   * Image object-URL caching is only active when bound to a non-null scope,
   * and is immediately cleared & revoked on sign-out or scope change.
   */
  getSessionScope?: () => string | null;
  /** Maximum retained object URLs in the account-scoped LRU image cache. */
  imageCacheLimit?: number;
}

interface CachedImageEntry {
  key: string;
  scope: string;
  assetId: string;
  url: string;
  pins: number;
  evicted: boolean;
  revoked: boolean;
}

interface InFlightImageLoad {
  key: string;
  scope: string;
  controller: AbortController;
  waiters: number;
  settled: boolean;
  promise: Promise<CachedImageEntry | { url: string; direct: true }>;
}

function abortError(signal?: AbortSignal): unknown {
  if (signal?.reason !== undefined) return signal.reason;
  return new DOMException('读取已中止。', 'AbortError');
}

export function createAssetContent(deps: AssetContentDependencies) {
  const maxCachedImages =
    deps.getSessionScope === undefined ? 0 : Math.max(0, Math.floor(deps.imageCacheLimit ?? DEFAULT_IMAGE_CACHE_LIMIT));
  const cachingConfigured = deps.getSessionScope !== undefined && maxCachedImages > 0;

  let activeScope: string | null = cachingConfigured ? (deps.getSessionScope?.() ?? null) : null;
  const cache = new Map<string, CachedImageEntry>();
  const liveEntries = new Set<CachedImageEntry>();
  const inFlight = new Map<string, InFlightImageLoad>();
  const listeners = new Set<(event: AuthEvent) => void>();
  let upstreamUnsubscribe: (() => void) | undefined;

  const revokeEntry = (entry: CachedImageEntry) => {
    entry.evicted = true;
    if (entry.revoked) return;
    entry.revoked = true;
    liveEntries.delete(entry);
    deps.revokeObjectURL(entry.url);
  };

  const evictOverflow = () => {
    if (cache.size <= maxCachedImages) return;
    for (const [entryKey, entry] of cache) {
      if (cache.size <= maxCachedImages) break;
      if (entry.pins > 0) continue;
      cache.delete(entryKey);
      revokeEntry(entry);
    }
  };

  const clearImageCache = () => {
    for (const pending of inFlight.values()) {
      pending.settled = true;
      pending.controller.abort();
    }
    inFlight.clear();
    cache.clear();
    for (const entry of Array.from(liveEntries)) {
      revokeEntry(entry);
    }
    liveEntries.clear();
  };

  const syncScope = (): string | null => {
    if (!cachingConfigured) return null;
    const nextScope = deps.getSessionScope?.() ?? null;
    if (nextScope !== activeScope) {
      clearImageCache();
      activeScope = nextScope;
    }
    return activeScope;
  };

  const handleAuthEvent = (event: AuthEvent) => {
    if (cachingConfigured) {
      clearImageCache();
      activeScope = event === 'signed-in' ? (deps.getSessionScope?.() ?? null) : null;
    }
    for (const listener of Array.from(listeners)) {
      listener(event);
    }
  };

  const ensureUpstreamSubscription = () => {
    if (upstreamUnsubscribe !== undefined) return;
    upstreamUnsubscribe = deps.subscribe(handleAuthEvent);
  };

  if (cachingConfigured) {
    ensureUpstreamSubscription();
  }

  const cacheKey = (scope: string, assetId: string) => `${scope}\0${assetId}`;

  const touchEntry = (entry: CachedImageEntry) => {
    if (entry.evicted || cache.get(entry.key) !== entry) return;
    cache.delete(entry.key);
    cache.set(entry.key, entry);
  };

  const acquireEntry = (entry: CachedImageEntry, signal?: AbortSignal): LoadedAssetResource => {
    signal?.throwIfAborted();
    touchEntry(entry);
    entry.pins += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      signal?.removeEventListener('abort', release);
      entry.pins = Math.max(0, entry.pins - 1);
      if (entry.evicted && entry.pins === 0) {
        revokeEntry(entry);
      } else {
        evictOverflow();
      }
    };
    signal?.addEventListener('abort', release, { once: true });
    return { url: entry.url, release, direct: false };
  };

  const evictImage = (assetId: string) => {
    const scope = syncScope();
    if (scope === null) return;
    const key = cacheKey(scope, assetId);
    const entry = cache.get(key);
    if (!entry) return;
    cache.delete(key);
    entry.evicted = true;
    if (entry.pins === 0) {
      revokeEntry(entry);
    }
  };

  const fetchBlob = async (assetId: string, signal: AbortSignal): Promise<Blob> => {
    if (deps.access !== undefined) return deps.access.load(assetId, signal);
    const response = await deps.fetch(`/api/v1/assets/${encodeURIComponent(assetId)}/content`, { signal });
    if (!response.ok) throw new Error('无法加载文件，请重试。');
    return response.blob();
  };

  const fromBlob = (blob: Blob, signal: AbortSignal): LoadedAssetResource => {
    signal.throwIfAborted();
    const url = deps.createObjectURL(blob);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      signal.removeEventListener('abort', release);
      deps.revokeObjectURL(url);
    };
    signal.addEventListener('abort', release, { once: true });
    return { url, release, direct: false };
  };

  const startCachedLoad = (scope: string, key: string, assetId: string, refresh: boolean): InFlightImageLoad => {
    const controller = new AbortController();
    const pending: InFlightImageLoad = {
      key,
      scope,
      controller,
      waiters: 0,
      settled: false,
      promise: Promise.resolve({ url: '', direct: true }),
    };
    pending.promise = (async () => {
      try {
        const source =
          deps.access?.imageSource !== undefined
            ? await deps.access.imageSource(assetId, controller.signal, refresh)
            : await fetchBlob(assetId, controller.signal);
        controller.signal.throwIfAborted();
        if (typeof source === 'string') {
          return { url: source, direct: true as const };
        }
        if (syncScope() !== scope || controller.signal.aborted) {
          throw new DOMException('登录已结束，请重新登录。', 'AbortError');
        }
        const url = deps.createObjectURL(source);
        const entry: CachedImageEntry = {
          key,
          scope,
          assetId,
          url,
          pins: 0,
          evicted: false,
          revoked: false,
        };
        const previous = cache.get(key);
        if (previous && previous !== entry) {
          cache.delete(key);
          previous.evicted = true;
          if (previous.pins === 0) revokeEntry(previous);
        }
        liveEntries.add(entry);
        cache.set(key, entry);
        return entry;
      } finally {
        pending.settled = true;
        if (inFlight.get(key) === pending) {
          inFlight.delete(key);
        }
      }
    })();
    if (!refresh) {
      inFlight.set(key, pending);
    }
    return pending;
  };

  const awaitPendingLoad = (
    pending: InFlightImageLoad,
    scope: string,
    signal: AbortSignal,
  ): Promise<LoadedAssetResource> =>
    new Promise<LoadedAssetResource>((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError(signal));
        return;
      }
      pending.waiters += 1;
      let done = false;
      const onAbort = () => {
        if (done) return;
        done = true;
        pending.waiters = Math.max(0, pending.waiters - 1);
        if (!pending.settled && pending.waiters === 0) {
          pending.settled = true;
          if (inFlight.get(pending.key) === pending) {
            inFlight.delete(pending.key);
          }
          pending.controller.abort();
        }
        reject(abortError(signal));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      void pending.promise.then(
        result => {
          signal.removeEventListener('abort', onAbort);
          if (done) return;
          done = true;
          if (signal.aborted) {
            reject(abortError(signal));
            return;
          }
          if (syncScope() !== scope) {
            reject(new DOMException('登录已结束，请重新登录。', 'AbortError'));
            return;
          }
          if ('direct' in result) {
            resolve({ url: result.url, release: () => {}, direct: true });
            return;
          }
          if (result.revoked) {
            reject(new DOMException('登录已结束，请重新登录。', 'AbortError'));
            return;
          }
          const resource = acquireEntry(result, signal);
          evictOverflow();
          resolve(resource);
        },
        error => {
          signal.removeEventListener('abort', onAbort);
          if (done) return;
          done = true;
          reject(error);
        },
      );
    });

  return {
    subscribe(listener: (event: AuthEvent) => void) {
      ensureUpstreamSubscription();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!cachingConfigured && listeners.size === 0 && upstreamUnsubscribe !== undefined) {
          upstreamUnsubscribe();
          upstreamUnsubscribe = undefined;
        }
      };
    },
    peekImage(assetId: string): string | undefined {
      const scope = syncScope();
      if (scope === null) return undefined;
      const entry = cache.get(cacheKey(scope, assetId));
      if (!entry || entry.revoked) return undefined;
      touchEntry(entry);
      return entry.url;
    },
    acquireCachedImage(assetId: string, signal?: AbortSignal): LoadedAssetResource | undefined {
      const scope = syncScope();
      if (scope === null) return undefined;
      const entry = cache.get(cacheKey(scope, assetId));
      if (!entry || entry.revoked) return undefined;
      return acquireEntry(entry, signal);
    },
    evictImage,
    clearImageCache,
    dispose() {
      clearImageCache();
      listeners.clear();
      upstreamUnsubscribe?.();
      upstreamUnsubscribe = undefined;
    },
    async loadImage(assetId: string, signal: AbortSignal, refresh = false): Promise<LoadedAssetResource> {
      signal.throwIfAborted();
      const scope = syncScope();
      if (scope === null) {
        if (deps.access?.imageSource === undefined) return this.load(assetId, signal);
        const source = await deps.access.imageSource(assetId, signal, refresh);
        signal.throwIfAborted();
        return typeof source === 'string' ? { url: source, release: () => {}, direct: true } : fromBlob(source, signal);
      }

      const key = cacheKey(scope, assetId);
      if (refresh) {
        evictImage(assetId);
      } else {
        const cached = cache.get(key);
        if (cached && !cached.revoked) {
          return acquireEntry(cached, signal);
        }
      }

      const existing = !refresh ? inFlight.get(key) : undefined;
      const pending =
        existing && !existing.settled && existing.scope === scope
          ? existing
          : startCachedLoad(scope, key, assetId, refresh);
      return awaitPendingLoad(pending, scope, signal);
    },
    async load(assetId: string, signal: AbortSignal) {
      const blob = await fetchBlob(assetId, signal);
      return fromBlob(blob, signal);
    },
  };
}

const defaultContent = createAssetContent({
  fetch: authenticatedFetch,
  access: assetAccess,
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: authSession.subscribe,
  getSessionScope: authSession.sessionBoundary,
  imageCacheLimit: DEFAULT_IMAGE_CACHE_LIMIT,
});
const AssetContentContext = createContext(defaultContent);
export const AssetContentProvider = AssetContentContext.Provider;
export function useAssetContent() {
  return useContext(AssetContentContext);
}

export function useProtectedImage(assetId: string) {
  const client = useAssetContent();
  const [retryState, setRetryState] = useState<{ assetId: string; count: number }>({ assetId, count: 0 });
  const attempt = retryState.assetId === assetId ? retryState.count : 0;
  const errorHandler = useRef<(version?: number) => void>(() => {});
  const loadVersion = useRef(0);
  const [state, setState] = useState<{
    client: typeof client;
    assetId: string;
    url?: string;
    error?: string;
    version?: number;
  }>(() => {
    const cachedUrl = client.peekImage?.(assetId);
    return cachedUrl === undefined ? { client, assetId } : { client, assetId, url: cachedUrl, version: 0 };
  });
  useEffect(() => {
    const controller = new AbortController();
    let release: (() => void) | undefined;
    let activeUrl: string | undefined;
    let direct = false;
    let retried = false;
    const unsubscribe = client.subscribe(event => {
      if (event !== 'signed-out') return;
      controller.abort();
      release?.();
      release = undefined;
      setState({ client, assetId, error: '登录已结束，请重新登录。' });
    });
    const load = (refresh: boolean) => {
      const version = ++loadVersion.current;
      activeUrl = undefined;
      release?.();
      release = undefined;
      setState({ client, assetId });
      void client.loadImage(assetId, controller.signal, refresh).then(
        resource => {
          release = resource.release;
          if (controller.signal.aborted) {
            release();
            release = undefined;
            return;
          }
          activeUrl = resource.url;
          direct = resource.direct;
          setState({ client, assetId, url: resource.url, version });
        },
        () => {
          if (!controller.signal.aborted) setState({ client, assetId, error: '无法加载图片，请重试。' });
        },
      );
    };
    errorHandler.current = version => {
      if (controller.signal.aborted || version !== loadVersion.current || activeUrl === undefined) return;
      activeUrl = undefined;
      if (direct && !retried) {
        retried = true;
        load(true);
      } else {
        client.evictImage?.(assetId);
        release?.();
        release = undefined;
        setState({ client, assetId, error: '无法加载图片，请重试。' });
      }
    };
    if (attempt === 0) {
      const cached = client.acquireCachedImage?.(assetId, controller.signal);
      if (cached !== undefined) {
        release = cached.release;
        activeUrl = cached.url;
        direct = cached.direct;
        loadVersion.current = 0;
        setState(prev =>
          prev.client === client &&
          prev.assetId === assetId &&
          prev.url === cached.url &&
          prev.error === undefined &&
          prev.version === 0
            ? prev
            : { client, assetId, url: cached.url, version: 0 },
        );
        return () => {
          controller.abort();
          release?.();
          unsubscribe();
          errorHandler.current = () => {};
        };
      }
    }
    load(attempt > 0);
    return () => {
      controller.abort();
      release?.();
      unsubscribe();
      errorHandler.current = () => {};
    };
  }, [assetId, attempt, client]);
  const current: { assetId: string; url?: string; error?: string; version?: number } =
    state.client === client && state.assetId === assetId
      ? state
      : (() => {
          const cachedUrl = attempt === 0 ? client.peekImage?.(assetId) : undefined;
          return cachedUrl === undefined ? { assetId } : { assetId, url: cachedUrl, version: 0 };
        })();
  return {
    assetId: current.assetId,
    ...(current.url === undefined ? {} : { url: current.url }),
    ...(current.error === undefined ? {} : { error: current.error }),
    ...(current.version === undefined ? {} : { version: current.version }),
    retry: () =>
      setRetryState(prev => ({
        assetId,
        count: (prev.assetId === assetId ? prev.count : 0) + 1,
      })),
    onError: (version?: number) => errorHandler.current(version),
  };
}
