import { createContext, useContext, useEffect, useState } from 'react';
import { authenticatedFetch, authSession } from '../auth/auth-client';
import type { AuthEvent } from '../auth/auth-session';
import { assetAccess } from './asset-access';

interface AssetContentDependencies {
  fetch: typeof fetch;
  access?: Pick<typeof assetAccess, 'load'>;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  subscribe: (listener: (event: AuthEvent) => void) => () => void;
}
export function createAssetContent(deps: AssetContentDependencies) {
  return {
    subscribe: deps.subscribe,
    async load(assetId: string, signal: AbortSignal) {
      const blob = deps.access === undefined ? await (async () => {
        const response = await deps.fetch(`/api/v1/assets/${encodeURIComponent(assetId)}/content`, { signal });
        if (!response.ok) throw new Error('无法加载文件，请重试。');
        return response.blob();
      })() : await deps.access.load(assetId, signal);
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
      return { url, release };
    },
  };
}
const defaultContent = createAssetContent({
  fetch: authenticatedFetch,
  access: assetAccess,
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  subscribe: authSession.subscribe,
});
const AssetContentContext = createContext(defaultContent);
export const AssetContentProvider = AssetContentContext.Provider;
export function useAssetContent() { return useContext(AssetContentContext); }

export function useProtectedImage(assetId: string) {
  const client = useAssetContent();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ assetId: string; url?: string; error?: string }>({ assetId });
  useEffect(() => {
    const controller = new AbortController();
    let release: (() => void) | undefined;
    setState({ assetId });
    const unsubscribe = client.subscribe((event) => {
      if (event !== 'signed-out') return;
      controller.abort();
      release?.();
      setState({ assetId, error: '登录已结束，请重新登录。' });
    });
    void client.load(assetId, controller.signal).then((resource) => {
      release = resource.release;
      if (controller.signal.aborted) { release(); return; }
      setState({ assetId, url: resource.url });
    }, () => {
      if (!controller.signal.aborted) setState({ assetId, error: '无法加载图片，请重试。' });
    });
    return () => { controller.abort(); release?.(); unsubscribe(); };
  }, [assetId, attempt, client]);
  return { ...(state.assetId === assetId ? state : { assetId }), retry: () => setAttempt((value) => value + 1) };
}
