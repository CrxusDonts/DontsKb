export type ToolSearch = {
  mode: 'search' | 'editor' | 'inbox' | 'capture';
  documentId?: string;
  q?: string;
  blockId?: string;
};
export type ToolItem = { id: string; title: string; excerpt?: string };
export function parseToolSearch(search: Record<string, unknown>): ToolSearch {
  return {
    mode: search.mode === 'editor' || search.mode === 'inbox' || search.mode === 'capture' ? search.mode : 'search',
    ...(typeof search.documentId === 'string' && search.documentId ? { documentId: search.documentId } : {}),
    ...(typeof search.q === 'string' && search.q ? { q: search.q } : {}),
    ...(typeof search.blockId === 'string' && search.blockId ? { blockId: search.blockId } : {}),
  };
}
export function createPluginRequests(deps: {
  authenticated: () => Promise<boolean>;
  search: (query: string) => Promise<readonly ToolItem[]>;
  prepareClose: (lock?: boolean) => Promise<boolean>;
  resumeInteraction?: () => void;
  prefill?: (text: string) => Promise<boolean>;
}) {
  return async (request: unknown): Promise<object> => {
    if (typeof request !== 'object' || request === null || !('type' in request)) throw new Error('Unsupported request');
    if (request.type === 'prefillCapture' && 'text' in request && typeof request.text === 'string')
      return { applied: (await deps.authenticated()) && !!(await deps.prefill?.(request.text)) };
    if (request.type === 'resumeInteraction') {
      deps.resumeInteraction?.();
      return { resumed: true };
    }
    if (request.type === 'prepareClose') {
      try {
        return { canClose: await deps.prepareClose('lock' in request && request.lock === true) };
      } catch {
        return { canClose: false };
      }
    }
    if (request.type !== 'search' || !('query' in request) || typeof request.query !== 'string')
      throw new Error('Unsupported request');
    if (!(await deps.authenticated())) return { authenticated: false, items: [] };
    const items = await deps.search(request.query);
    if (!(await deps.authenticated())) return { authenticated: false, items: [] };
    return {
      authenticated: true,
      items: items.slice(0, 8).map(item => ({
        id: item.id,
        title: item.title,
        ...(item.excerpt === undefined ? {} : { excerpt: item.excerpt }),
      })),
    };
  };
}

type NativeMessage =
  | { type: 'authChanged' }
  | { type: 'ready'; version: 1 }
  | { type: 'title'; title: string }
  | { type: 'appearance'; scheme: 'light' | 'dark' }
  | { type: 'openDocument'; documentId: string; title?: string; blockId?: string };
declare global {
  interface Window {
    dontsToolPlugin?: { request: (request: unknown) => Promise<object> };
  }
}
export function postToolMessage(message: NativeMessage): boolean {
  const host = window as unknown as {
    webkit?: { messageHandlers?: { dontsTool?: { postMessage: (message: NativeMessage) => void } } };
  };
  const bridge = host.webkit?.messageHandlers?.dontsTool;
  if (!bridge) return false;
  bridge.postMessage(message);
  return true;
}
