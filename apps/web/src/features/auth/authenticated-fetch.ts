import type { AuthSession } from './auth-session';

function withAbort<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createAuthenticatedFetch(deps: { fetch: typeof fetch; session: AuthSession; apiOrigin: string }): typeof fetch {
  return async (input, init) => {
    const source = input instanceof Request ? input : new URL(String(input), deps.apiOrigin).href;
    const request = new Request(source, { ...init, credentials: 'omit', redirect: 'error' });
    request.signal.throwIfAborted();
    const url = new URL(request.url);
    if (url.origin !== new URL(deps.apiOrigin).origin || !url.pathname.startsWith('/api/v1/')) {
      const headers = new Headers(request.headers);
      headers.delete('Authorization');
      return deps.fetch(new Request(request, { headers }));
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([request.signal, controller.signal]);
    const unsubscribe = deps.session.subscribe((event) => { if (event === 'signed-out') controller.abort(); });
    try {
      const send = async (token: string | null) => {
        signal.throwIfAborted();
        if (token === null) throw new Error('Your session has ended. Please sign in again.');
        const headers = new Headers(request.headers);
        headers.set('Authorization', `Bearer ${token}`);
        return deps.fetch(new Request(request.clone(), { headers, signal }));
      };
      const token = await withAbort(deps.session.getAccessToken(), signal);
      const response = await send(token);
      if (response.status !== 401 || token === null) return response;
      const refreshed = await withAbort(deps.session.getAccessToken(token), signal);
      return refreshed === null ? response : await send(refreshed);
    } finally { unsubscribe(); }
  };
}
