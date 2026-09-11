import { createApiClient } from '@dontskb/api-client';
import type { SdkContext } from './context.js';
import { httpError, SdkError } from './errors.js';
import type { SessionManager } from './session.js';

export function normalizeBaseUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    throw new SdkError('invalid_input', 'baseUrl must be an HTTP(S) URL without credentials, query or fragment.');
  }
}
function wait<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(new SdkError('abort', 'Request canceled.'));
  }
  return new Promise((resolve, reject) => {
    const abort = () => reject(new SdkError('abort', 'Request canceled.'));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new SdkError('abort', 'Request canceled.'));
    };
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', abort);
        resolve();
      },
      Math.min(ms, 2_147_483_647),
    );
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
function backoff(response: Response | undefined, attempt: number): number {
  const value = response?.headers.get('Retry-After');
  if (value) {
    const seconds = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(seconds)) return Math.max(0, seconds);
  }
  return Math.floor(100 * 2 ** attempt * (0.5 + Math.random()));
}
export function createContext(
  baseUrl: string,
  fetcher: typeof fetch,
  session: SessionManager,
  timeoutMs: number,
  objectFetch: typeof fetch,
): SdkContext {
  const ctx: SdkContext = {
    baseUrl,
    session,
    timeoutMs,
    objectFetch,
    async call(operation, options = {}) {
      const timeout = AbortSignal.timeout(ctx.timeoutMs);
      const sessionSignal = session.signal;
      const signal = AbortSignal.any([timeout, sessionSignal, ...(options.signal ? [options.signal] : [])]);
      let sent = false;
      let ambiguous = false;
      const retryable = options.retry === 'safe' || options.retry === 'idempotent';
      try {
        let token = await wait(session.getAccessToken(undefined, signal), signal);
        let refreshed = false;
        let attempt = 0;
        while (true) {
          let response: Response | undefined;
          try {
            const api = createApiClient(baseUrl, async input => {
              if (signal.aborted) throw new SdkError('abort', 'Request canceled.');
              const original = input as Request;
              const url = new URL(original.url);
              if (
                url.origin !== new URL(baseUrl).origin ||
                !url.pathname.startsWith(`${new URL(baseUrl).pathname.replace(/\/$/, '')}/api/v1/`)
              ) {
                throw new SdkError('invalid_input', 'Request is outside the configured API.');
              }
              const headers = new Headers(original.headers);
              headers.set('Authorization', `Bearer ${token}`);
              headers.delete('Cookie');
              const request = new Request(original, { headers, credentials: 'omit', redirect: 'error', signal });
              sent = true;
              response = await wait(fetcher(request), signal);
              return response;
            });
            const result = await wait(operation(api), signal);
            if (signal.aborted) throw new SdkError('abort', 'Request canceled.');
            if (result.response.ok) return result.data!;
            if (result.response.status === 401 && !refreshed) {
              token = await wait(session.getAccessToken(token, signal), signal);
              refreshed = true;
              continue;
            }
            const status = result.response.status;
            const uncertain = status === 408 || status >= 500;
            if (uncertain) ambiguous = true;
            const error =
              uncertain && options.retry !== 'safe'
                ? new SdkError('unknown_outcome', 'The server outcome could not be confirmed.', { status })
                : httpError(status, result.error);
            if (!retryable || !(uncertain || status === 429) || attempt >= 2) throw error;
          } catch (error) {
            if (signal.aborted) throw error;
            if (error instanceof SdkError) throw error;
            ambiguous = sent;
            if (!retryable || attempt >= 2)
              throw new SdkError(
                options.retry === 'safe' ? 'transport' : 'unknown_outcome',
                'Request could not be confirmed.',
              );
          }
          await delay(backoff(response, attempt++), signal);
        }
      } catch (error) {
        if (signal.aborted) {
          if (sent && options.retry !== 'safe')
            throw new SdkError('unknown_outcome', 'Request ended before its outcome could be confirmed.');
          throw new SdkError(
            timeout.aborted ? 'timeout' : 'abort',
            timeout.aborted ? 'Request timed out.' : 'Request canceled.',
          );
        }
        if (error instanceof SdkError) {
          if (ambiguous && options.retry !== 'safe' && error.kind !== 'unknown_outcome') {
            throw new SdkError('unknown_outcome', 'An earlier write attempt could not be confirmed.', {
              reason: error.kind,
              ...(error.status === undefined ? {} : { status: error.status }),
              ...(error.code === undefined ? {} : { code: error.code }),
            });
          }
          throw error;
        }
        throw new SdkError(ambiguous ? 'unknown_outcome' : 'transport', 'Request failed.');
      }
    },
  };
  return ctx;
}
