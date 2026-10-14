type NativeFetch = (
  input: RequestInfo | URL,
  init?: RequestInit & { maxRedirections?: number; connectTimeout?: number },
) => Promise<Response>;

/** Tauri's plugin reads cancellation from init, not Request.signal. */
export function createDesktopTransport(
  apiOrigin: string,
  nativeFetch: NativeFetch,
  allowLocalHttp = false,
  clientLabel = '桌面端',
  localPorts = ['3000', '59020'],
): typeof fetch {
  return async (input, init) => {
    const source = input instanceof Request ? input : new URL(String(input), apiOrigin).href;
    const request = new Request(source, { ...init, credentials: 'omit', redirect: 'error' });
    const url = new URL(request.url);
    const localHttp =
      allowLocalHttp &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      localPorts.includes(url.port);
    if ((!localHttp && url.protocol !== 'https:') || url.username || url.password)
      throw new Error(`${clientLabel}仅允许安全的 HTTPS 请求。`);
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    if (url.origin !== apiOrigin || !url.pathname.startsWith('/api/v1/')) headers.delete('Authorization');
    request.signal.throwIfAborted();
    const response = await nativeFetch(new Request(request, { headers }), {
      signal: request.signal,
      maxRedirections: 0,
      connectTimeout: 15_000,
    });
    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => {});
      throw new Error(`${clientLabel}拒绝重定向请求，请检查服务器地址。`);
    }
    return response;
  };
}
