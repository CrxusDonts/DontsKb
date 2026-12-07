import { blogErrorPage, shareErrorPage } from '../blog-error-page';

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBinding;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const MAIN_SPA_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' blob: ipc: http://ipc.localhost https:; media-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-src 'self' https://embed.diagrams.net; form-action 'self'";

const BLOG_SITE_PREFIX = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)/;
const FILE_EXTENSION_SEGMENT = /\/[^/]+\.[^/]+$/;
const EMPTY_BODY_STATUSES = new Set([204, 205, 304]);
const NON_DOCUMENT_FETCH_DESTINATIONS = new Set([
  'audio',
  'audioworklet',
  'embed',
  'fencedframe',
  'font',
  'image',
  'manifest',
  'object',
  'paintworklet',
  'report',
  'script',
  'serviceworker',
  'sharedworker',
  'style',
  'track',
  'video',
  'worker',
  'xslt',
]);
const BLOCKED_LOCATION_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.invalid'];
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isBackendApiPath(pathname: string): boolean {
  return (
    pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health' || pathname.startsWith('/health/')
  );
}

function isPublicSharePath(pathname: string): boolean {
  return (
    pathname === '/s' ||
    pathname.startsWith('/s/') ||
    pathname === '/api/v1/public/shares' ||
    pathname.startsWith('/api/v1/public/shares/')
  );
}

function shareNotFoundResponse(method: string): Response {
  return new Response(method === 'HEAD' ? null : shareErrorPage(404), {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function isPublicBlogPath(pathname: string): boolean {
  return (
    pathname === '/blog' ||
    pathname.startsWith('/blog/') ||
    pathname === '/blog-preview' ||
    pathname.startsWith('/blog-preview/') ||
    pathname.startsWith('/blog-assets/') ||
    pathname === '/robots.txt'
  );
}

const UPSTREAM_TIMEOUT_DESC = '服务器响应超时，请稍后刷新确认结果后重试';

function isUpstreamGatewayFailure(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 526) || status === 530;
}

function isUpstreamTimeout(status: number): boolean {
  return status === 504 || status === 524;
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const essence = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return /^application\/(?:[a-z0-9.+-]+\+)?json$/.test(essence) || essence === 'text/json';
}

function isJsonOnlyAccept(accept: string | null): boolean {
  if (!accept || !accept.trim()) {
    return false;
  }
  const mediaTypes = accept
    .split(',')
    .map(part => part.split(';', 1)[0]?.trim().toLowerCase() ?? '')
    .filter(Boolean);
  if (mediaTypes.length === 0) {
    return false;
  }
  const acceptsDocumentOrWildcard = mediaTypes.some(
    type => type === 'text/html' || type === 'application/xhtml+xml' || type === 'text/*' || type === '*/*',
  );
  if (acceptsDocumentOrWildcard) {
    return false;
  }
  return mediaTypes.some(
    type => type === 'application/json' || type === 'text/json' || /^application\/[a-z0-9.+-]+\+json$/.test(type),
  );
}

function shouldRejectSpaFallback(request: Request, pathname: string): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return true;
  }
  if (pathname === '/assets' || pathname.startsWith('/assets/') || FILE_EXTENSION_SEGMENT.test(pathname)) {
    return true;
  }
  const fetchDest = request.headers.get('sec-fetch-dest')?.trim().toLowerCase();
  if (fetchDest && NON_DOCUMENT_FETCH_DESTINATIONS.has(fetchDest)) {
    return true;
  }
  return isJsonOnlyAccept(request.headers.get('accept'));
}

function isPrivateOrInternalIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every(part => /^(?:0|[1-9][0-9]{0,2})$/.test(part))) {
    return false;
  }
  const [a, b] = parts.map(Number) as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || BLOCKED_LOCATION_HOST_SUFFIXES.some(suffix => host.endsWith(suffix))) {
    return true;
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    return (
      inner === '::1' ||
      inner === '::' ||
      inner.startsWith('::ffff:') ||
      inner.startsWith('fc') ||
      inner.startsWith('fd') ||
      inner.startsWith('fe8') ||
      inner.startsWith('fe9') ||
      inner.startsWith('fea') ||
      inner.startsWith('feb')
    );
  }
  if (isPrivateOrInternalIpv4(host)) {
    return true;
  }
  return !host.includes('.');
}

function normalizeRedirectLocation(rawLocation: string, requestUrl: URL): string | null {
  const trimmed = rawLocation.trim();
  if (!trimmed || CONTROL_CHARS.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, requestUrl);
  } catch {
    return null;
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const parsedHost = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const requestHost = requestUrl.hostname.toLowerCase().replace(/\.$/, '');
  if (parsedHost === requestHost) {
    const origin = requestUrl.protocol === 'https:' ? `https://${requestUrl.host}` : requestUrl.origin;
    return `${origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  if (isInternalHost(parsedHost)) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  if (parsed.protocol === 'http:') {
    return null;
  }
  return parsed.toString();
}

function sanitizeRedirectLocationHeader(headers: Headers, requestUrl: URL): void {
  const rawLocation = headers.get('location');
  if (rawLocation === null) {
    return;
  }
  const normalized = normalizeRedirectLocation(rawLocation, requestUrl);
  if (normalized === null) {
    headers.delete('location');
  } else {
    headers.set('location', normalized);
  }
}

async function finalizeResponseBody(
  response: Response,
  method: string,
  headers: Headers = new Headers(response.headers),
): Promise<Response> {
  if (method === 'HEAD' || EMPTY_BODY_STATUSES.has(response.status)) {
    await response.body?.cancel();
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function stripUpstreamCredentials(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  headers.delete('cookie');
  return new Request(request, { headers, redirect: 'manual' });
}

async function sanitizePublicResponse(
  response: Response,
  requestUrl: URL,
  method: string,
  extraHeaders?: Record<string, string> | undefined,
): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  if (response.status >= 300 && response.status < 400) {
    sanitizeRedirectLocationHeader(headers, requestUrl);
  }
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return await finalizeResponseBody(response, method, headers);
}

function backendUnavailableResponse(method: string): Response {
  return new Response(
    method === 'HEAD' ? null : JSON.stringify({ code: 'upstream_unavailable', desc: '上游服务暂不可用', data: null }),
    {
      status: 502,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

function backendTimeoutResponse(method: string): Response {
  return new Response(
    method === 'HEAD' ? null : JSON.stringify({ code: 'upstream_timeout', desc: UPSTREAM_TIMEOUT_DESC, data: null }),
    {
      status: 504,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

function blogUnavailableResponse(pathname: string, method: string): Response {
  const siteKey = BLOG_SITE_PREFIX.exec(pathname)?.[1];
  const home = siteKey ? `/blog/${siteKey}` : '/';
  return new Response(method === 'HEAD' ? null : blogErrorPage(503, home), {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function shareUnavailableResponse(method: string): Response {
  return new Response(method === 'HEAD' ? null : shareErrorPage(503), {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function spaUnavailableResponse(method: string): Response {
  return new Response(method === 'HEAD' ? null : 'Service Unavailable', {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function proxyBackendApi(
  request: Request,
  pathname: string,
  requestUrl: URL,
  upstreamFetch: FetchLike,
): Promise<Response> {
  try {
    const response = await upstreamFetch(new Request(request, { redirect: 'manual' }));
    if (isUpstreamGatewayFailure(response.status) && !isJsonContentType(response.headers.get('content-type'))) {
      await response.body?.cancel();
      console.error(
        JSON.stringify({
          event: 'backend_upstream_gateway_failure',
          status: response.status,
          method: request.method,
          pathname,
        }),
      );
      return isUpstreamTimeout(response.status)
        ? backendTimeoutResponse(request.method)
        : backendUnavailableResponse(request.method);
    }
    const headers = new Headers(response.headers);
    if (response.status >= 300 && response.status < 400) {
      sanitizeRedirectLocationHeader(headers, requestUrl);
    }
    return await finalizeResponseBody(response, request.method, headers);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'backend_proxy_fetch_failed',
        method: request.method,
        pathname,
        error: errorMessage(error),
      }),
    );
    return backendUnavailableResponse(request.method);
  }
}

async function proxyPublicBlog(
  request: Request,
  pathname: string,
  requestUrl: URL,
  upstreamFetch: FetchLike,
): Promise<Response> {
  try {
    const response = await upstreamFetch(stripUpstreamCredentials(request));
    if (isUpstreamGatewayFailure(response.status)) {
      await response.body?.cancel();
      console.error(
        JSON.stringify({
          event: 'blog_upstream_gateway_failure',
          status: response.status,
          method: request.method,
          pathname,
        }),
      );
      return blogUnavailableResponse(pathname, request.method);
    }
    const extraHeaders =
      pathname === '/robots.txt'
        ? {
            'Cache-Control': response.ok ? 'public, max-age=3600' : 'no-store',
            'X-Content-Type-Options': 'nosniff',
          }
        : undefined;
    return await sanitizePublicResponse(response, requestUrl, request.method, extraHeaders);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'blog_proxy_fetch_failed',
        method: request.method,
        pathname,
        error: errorMessage(error),
      }),
    );
    return blogUnavailableResponse(pathname, request.method);
  }
}

async function proxyPublicShare(request: Request, requestUrl: URL, upstreamFetch: FetchLike): Promise<Response> {
  const { pathname } = requestUrl;
  if (
    pathname === '/s' ||
    pathname === '/s/' ||
    pathname === '/api/v1/public/shares' ||
    pathname === '/api/v1/public/shares/'
  ) {
    return shareNotFoundResponse(request.method);
  }
  const upstreamUrl = new URL(requestUrl.toString());
  if (pathname.startsWith('/s/')) {
    upstreamUrl.pathname = `/api/v1/public/shares/${pathname.slice('/s/'.length)}`;
  }
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  headers.delete('cookie');
  const upstreamRequest = new Request(upstreamUrl.toString(), {
    method: request.method,
    headers,
    redirect: 'manual',
  });
  try {
    const response = await upstreamFetch(upstreamRequest);
    if (isUpstreamGatewayFailure(response.status)) {
      await response.body?.cancel();
      console.error(
        JSON.stringify({
          event: 'share_upstream_gateway_failure',
          status: response.status,
          method: request.method,
        }),
      );
      return shareUnavailableResponse(request.method);
    }
    return await sanitizePublicResponse(response, requestUrl, request.method, {
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'share_proxy_fetch_failed',
        method: request.method,
        error: errorMessage(error),
      }),
    );
    return shareUnavailableResponse(request.method);
  }
}

async function serveSpaFallback(request: Request, pathname: string, env: WorkerEnv): Promise<Response> {
  const assetHeaders = new Headers(request.headers);
  assetHeaders.delete('authorization');
  assetHeaders.delete('cookie');

  let assetResponse: Response;
  try {
    assetResponse = await env.ASSETS.fetch(new Request(request, { headers: assetHeaders }));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'spa_asset_fetch_failed',
        method: request.method,
        pathname,
        error: errorMessage(error),
      }),
    );
    return spaUnavailableResponse(request.method);
  }

  if (assetResponse.status !== 404 || shouldRejectSpaFallback(request, pathname)) {
    return await finalizeResponseBody(assetResponse, request.method);
  }

  await assetResponse.body?.cancel();
  const indexUrl = new URL('/index.html', request.url);
  const indexHeaders = new Headers(assetHeaders);
  indexHeaders.delete('range');
  indexHeaders.delete('if-range');
  indexHeaders.delete('if-none-match');
  indexHeaders.delete('if-modified-since');

  let indexResponse: Response;
  try {
    indexResponse = await env.ASSETS.fetch(new Request(indexUrl, { method: request.method, headers: indexHeaders }));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'spa_index_fetch_failed',
        method: request.method,
        pathname,
        error: errorMessage(error),
      }),
    );
    return spaUnavailableResponse(request.method);
  }

  if (!indexResponse.ok && indexResponse.status !== 304) {
    return await finalizeResponseBody(indexResponse, request.method);
  }

  const headers = new Headers(indexResponse.headers);
  headers.set('Cache-Control', 'no-cache');
  headers.set('Content-Security-Policy', MAIN_SPA_CSP);
  return await finalizeResponseBody(indexResponse, request.method, headers);
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  upstreamFetch: FetchLike = fetch,
): Promise<Response> {
  const requestUrl = new URL(request.url);
  const { pathname } = requestUrl;
  if (isPublicSharePath(pathname)) {
    return proxyPublicShare(request, requestUrl, upstreamFetch);
  }
  if (isBackendApiPath(pathname)) {
    return proxyBackendApi(request, pathname, requestUrl, upstreamFetch);
  }
  if (isPublicBlogPath(pathname)) {
    return proxyPublicBlog(request, pathname, requestUrl, upstreamFetch);
  }
  return serveSpaFallback(request, pathname, env);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
