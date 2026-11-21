import type { AuthSession } from './auth-session';

function withAbort<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function preserveResponseMetadata(response: Response, source: Response): Response {
  const clone = response.clone.bind(response);
  Object.defineProperties(response, {
    url: { value: source.url },
    type: { value: source.type },
    redirected: { value: source.redirected },
    clone: { value: () => preserveResponseMetadata(clone(), source) },
  });
  return response;
}

function retainBodyCancellation(response: Response, signal: AbortSignal, unsubscribe: () => void): Response {
  // Some browsers expose an empty stream for native no-content responses.
  // Reconstructing those statuses with a stream body throws in Response().
  if (response.body === null || [204, 205, 304].includes(response.status)) {
    unsubscribe();
    return response;
  }
  const reader = response.body.getReader();
  let ended = false;
  let reading = false;
  let sourceClosed = false;
  let streamController: ReadableStreamDefaultController<Uint8Array>;
  const finish = () => {
    signal.removeEventListener('abort', abort);
    unsubscribe();
  };
  const abort = () => {
    if (ended) return;
    ended = true;
    streamController.error(signal.reason);
    finish();
    void reader.cancel(signal.reason).catch(() => {});
  };
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        streamController = controller;
      },
      async pull(controller) {
        reading = true;
        try {
          const next = await reader.read();
          if (ended) return;
          if (next.done) {
            ended = true;
            controller.close();
            finish();
          } else {
            controller.enqueue(next.value);
            if (sourceClosed) {
              ended = true;
              controller.close();
              finish();
            }
          }
        } catch (error) {
          if (ended) return;
          ended = true;
          controller.error(error);
          finish();
        } finally {
          reading = false;
        }
      },
      cancel(reason) {
        if (ended) return;
        ended = true;
        finish();
        return reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
  // Observe empty/failed bodies even if the caller never starts a read. Do not
  // close during a pending read: its last chunk must still reach the consumer.
  void reader.closed.then(
    () => {
      sourceClosed = true;
      if (ended || reading) return;
      ended = true;
      streamController.close();
      finish();
    },
    (error: unknown) => {
      if (ended) return;
      ended = true;
      streamController.error(error);
      finish();
    },
  );
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  return preserveResponseMetadata(
    new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    }),
    response,
  );
}

function discardResponse(response: Response | undefined) {
  if (response?.body !== null && response?.body !== undefined) {
    void response.body.cancel().catch(() => {});
  }
}

export function createAuthenticatedFetch(deps: {
  fetch: typeof fetch;
  session: AuthSession;
  apiOrigin: string;
}): typeof fetch {
  return async (input, init) => {
    const source = input instanceof Request ? input : new URL(String(input), deps.apiOrigin).href;
    const request = new Request(source, { ...init, credentials: 'omit', redirect: 'error' });
    request.signal.throwIfAborted();
    const url = new URL(request.url);
    request.headers.delete('Cookie');
    if (url.origin !== new URL(deps.apiOrigin).origin || !url.pathname.startsWith('/api/v1/')) {
      const headers = new Headers(request.headers);
      headers.delete('Authorization');
      return deps.fetch(new Request(request, { headers }));
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([request.signal, controller.signal]);
    const unsubscribe = deps.session.subscribe(event => {
      if (event === 'signed-out') controller.abort();
    });
    let response: Response | undefined;
    try {
      const send = async (token: string | null) => {
        signal.throwIfAborted();
        if (token === null) throw new Error('登录状态已失效，请重新登录。');
        const headers = new Headers(request.headers);
        headers.set('Authorization', `Bearer ${token}`);
        return deps.fetch(new Request(request.clone(), { headers, signal }));
      };
      const token = await withAbort(deps.session.getAccessToken(), signal);
      response = await send(token);
      if (response.status === 401 && token !== null) {
        unsubscribe();
        await deps.session.rejectToken(token);
        return response;
      }
      const renewedExpiresAt = response.headers.get('X-Session-Expires-At');
      if (renewedExpiresAt && token !== null) {
        void deps.session.extendExpiry(token, renewedExpiresAt).catch(() => {});
      }
      return retainBodyCancellation(response, signal, unsubscribe);
    } catch (error) {
      discardResponse(response);
      unsubscribe();
      throw error;
    }
  };
}
