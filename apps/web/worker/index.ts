import { blogErrorPage } from '../blog-error-page';

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBinding;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const MAIN_SPA_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' blob: ipc: http://ipc.localhost https:; media-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-src 'self' https://embed.diagrams.net; form-action 'self'";

const BLOG_SEARCH_PATH = /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*\/-\/search\/results\.json$/;
const BLOG_SITE_PREFIX = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)/;
const FILE_EXTENSION_SEGMENT = /\/[^/]+\.[^/]+$/;

function isBackendApiPath(pathname: string): boolean {
  return (
    pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health' || pathname.startsWith('/health/')
  );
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

function isUpstreamGatewayFailure(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || status === 530;
}

function stripUpstreamCredentials(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  headers.delete('cookie');
  return new Request(request, { headers, redirect: 'manual' });
}

function sanitizePublicResponse(response: Response, extraHeaders?: Record<string, string> | undefined): Response {
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function blogUnavailableResponse(pathname: string, isSearchJson: boolean): Response {
  const baseHeaders = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (isSearchJson) {
    return new Response(JSON.stringify({ message: '暂时无法搜索，请稍后重试。' }), {
      status: 503,
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
  }
  const siteKey = BLOG_SITE_PREFIX.exec(pathname)?.[1];
  const home = siteKey ? `/blog/${siteKey}` : '/';
  return new Response(blogErrorPage(503, home), {
    status: 503,
    headers: {
      ...baseHeaders,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

async function proxyBackendApi(request: Request, upstreamFetch: FetchLike): Promise<Response> {
  try {
    return await upstreamFetch(new Request(request, { redirect: 'manual' }));
  } catch {
    return new Response(JSON.stringify({ code: 'upstream_unavailable', desc: '上游服务暂不可用', data: null }), {
      status: 502,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
}

async function proxyPublicBlog(request: Request, pathname: string, upstreamFetch: FetchLike): Promise<Response> {
  const isSearchJson = BLOG_SEARCH_PATH.test(pathname);
  if (isSearchJson && request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: {
        Allow: 'GET, HEAD',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  try {
    const response = await upstreamFetch(stripUpstreamCredentials(request));
    if (isUpstreamGatewayFailure(response.status)) {
      await response.body?.cancel();
      return blogUnavailableResponse(pathname, isSearchJson);
    }
    return sanitizePublicResponse(
      response,
      isSearchJson
        ? {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          }
        : undefined,
    );
  } catch {
    return blogUnavailableResponse(pathname, isSearchJson);
  }
}

async function serveSpaFallback(request: Request, pathname: string, env: WorkerEnv): Promise<Response> {
  const assetResponse = await env.ASSETS.fetch(request);
  if (
    assetResponse.status !== 404 ||
    (request.method !== 'GET' && request.method !== 'HEAD') ||
    FILE_EXTENSION_SEGMENT.test(pathname)
  ) {
    return assetResponse;
  }

  await assetResponse.body?.cancel();
  const indexUrl = new URL('/index.html', request.url);
  const indexRequest = new Request(indexUrl, { method: request.method, headers: request.headers });
  const indexResponse = await env.ASSETS.fetch(indexRequest);
  if (!indexResponse.ok) {
    return indexResponse;
  }

  const headers = new Headers(indexResponse.headers);
  headers.set('Cache-Control', 'no-cache');
  headers.set('Content-Security-Policy', MAIN_SPA_CSP);
  return new Response(indexResponse.body, {
    status: 200,
    statusText: 'OK',
    headers,
  });
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  upstreamFetch: FetchLike = fetch,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (isBackendApiPath(pathname)) {
    return proxyBackendApi(request, upstreamFetch);
  }
  if (isPublicBlogPath(pathname)) {
    return proxyPublicBlog(request, pathname, upstreamFetch);
  }
  return serveSpaFallback(request, pathname, env);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
