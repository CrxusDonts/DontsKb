import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { authenticatedFetch, authSession } from '../auth/auth-client';
import type { AuthEvent } from '../auth/auth-session';
import { assetAccess } from './asset-access';

interface AssetContentDependencies {
  fetch: typeof fetch;
  access?: Pick<typeof assetAccess, 'load'> & {
    imageSource?: (assetId: string, signal: AbortSignal, refresh?: boolean) => Promise<string | Blob>;
  };
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  subscribe: (listener: (event: AuthEvent) => void) => () => void;
}
export function createAssetContent(deps: AssetContentDependencies) {
  const fromBlob = (blob: Blob, signal: AbortSignal) => {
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
  return {
    subscribe: deps.subscribe,
    async loadImage(
      assetId: string,
      signal: AbortSignal,
      refresh = false,
    ): Promise<{ url: string; release: () => void; direct: boolean }> {
      if (deps.access?.imageSource === undefined) return this.load(assetId, signal);
      const source = await deps.access.imageSource(assetId, signal, refresh);
      signal.throwIfAborted();
      return typeof source === 'string' ? { url: source, release: () => {}, direct: true } : fromBlob(source, signal);
    },
    async load(assetId: string, signal: AbortSignal) {
      const blob =
        deps.access === undefined
          ? await (async () => {
              const response = await deps.fetch(`/api/v1/assets/${encodeURIComponent(assetId)}/content`, { signal });
              if (!response.ok) throw new Error('无法加载文件，请重试。');
              return response.blob();
            })()
          : await deps.access.load(assetId, signal);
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
});
const AssetContentContext = createContext(defaultContent);
export const AssetContentProvider = AssetContentContext.Provider;
export function useAssetContent() {
  return useContext(AssetContentContext);
}

export function useProtectedImage(assetId: string) {
  const client = useAssetContent();
  const [attempt, setAttempt] = useState(0);
  const errorHandler = useRef<(version?: number) => void>(() => {});
  const loadVersion = useRef(0);
  const [state, setState] = useState<{ assetId: string; url?: string; error?: string; version?: number }>({ assetId });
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
      setState({ assetId, error: '登录已结束，请重新登录。' });
    });
    const load = (refresh: boolean) => {
      const version = ++loadVersion.current;
      activeUrl = undefined;
      release?.();
      setState({ assetId });
      void client.loadImage(assetId, controller.signal, refresh).then(
        resource => {
          release = resource.release;
          if (controller.signal.aborted) {
            release();
            return;
          }
          activeUrl = resource.url;
          direct = resource.direct;
          setState({ assetId, url: resource.url, version });
        },
        () => {
          if (!controller.signal.aborted) setState({ assetId, error: '无法加载图片，请重试。' });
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
        release?.();
        setState({ assetId, error: '无法加载图片，请重试。' });
      }
    };
    load(attempt > 0);
    return () => {
      controller.abort();
      release?.();
      unsubscribe();
      errorHandler.current = () => {};
    };
  }, [assetId, attempt, client]);
  return {
    ...(state.assetId === assetId ? state : { assetId }),
    retry: () => setAttempt(value => value + 1),
    onError: (version?: number) => errorHandler.current(version),
  };
}
