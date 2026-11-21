import { describe, expect, it, vi } from 'vitest';
import { type FetchLike, handleRequest, type WorkerEnv } from '../../../worker/index';

function createMockAssets(map: Record<string, { status: number; body?: string; headers?: Record<string, string> }>): {
  env: WorkerEnv;
  calls: string[];
} {
  const calls: string[] = [];
  const env: WorkerEnv = {
    ASSETS: {
      async fetch(input: RequestInfo | URL): Promise<Response> {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const { pathname } = new URL(url);
        calls.push(pathname);
        const match = map[pathname];
        if (!match) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response(match.body ?? '', {
          status: match.status,
          ...(match.headers ? { headers: match.headers } : {}),
        });
      },
    },
  };
  return { env, calls };
}

describe('Cloudflare edge proxy worker', () => {
  it('streams /api/* and /health/* to upstream with credentials intact', async () => {
    const { env } = createMockAssets({});
    let capturedRequest: Request | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"ok":true}\n\n'));
        controller.close();
      },
    });
    const upstreamFetch: FetchLike = async input => {
      capturedRequest = input instanceof Request ? input : new Request(input);
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };

    const req = new Request('https://kb.ddonts.com/api/v1/agent/stream', {
      method: 'POST',
      headers: { Authorization: 'Bearer opaque-token', Cookie: 'unrelated=1' },
      body: JSON.stringify({ prompt: 'hi' }),
    });
    const res = await handleRequest(req, env, upstreamFetch);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    expect(await res.text()).toBe('data: {"ok":true}\n\n');
    expect(capturedRequest).not.toBeNull();
    expect(capturedRequest!.headers.get('authorization')).toBe('Bearer opaque-token');
    expect(capturedRequest!.redirect).toBe('manual');
  });

  it('returns 502 JSON when /api/* or /health/* upstream fails', async () => {
    const { env } = createMockAssets({});
    const upstreamFetch = vi.fn<FetchLike>().mockRejectedValue(new Error('network error'));

    const res = await handleRequest(new Request('https://kb.ddonts.com/health/ready'), env, upstreamFetch);

    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      code: 'upstream_unavailable',
      desc: '上游服务暂不可用',
      data: null,
    });
  });

  it('strips Authorization, Cookie, and Set-Cookie on public blog routes', async () => {
    const { env } = createMockAssets({});
    let capturedRequest: Request | null = null;
    const upstreamFetch: FetchLike = async input => {
      capturedRequest = input instanceof Request ? input : new Request(input);
      return new Response('<html>blog</html>', {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'session=leak; HttpOnly',
          'Content-Security-Policy': "frame-ancestors 'self'",
        },
      });
    };

    const req = new Request('https://kb.ddonts.com/blog/my-site/-/posts?page=2', {
      headers: {
        Authorization: 'Bearer secret-token',
        Cookie: 'session=secret',
      },
    });
    const res = await handleRequest(req, env, upstreamFetch);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<html>blog</html>');
    expect(capturedRequest!.headers.get('authorization')).toBeNull();
    expect(capturedRequest!.headers.get('cookie')).toBeNull();
    expect(capturedRequest!.redirect).toBe('manual');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
  });

  it('enforces GET/HEAD on blog search JSON and returns 503 JSON on upstream failure', async () => {
    const { env } = createMockAssets({});
    const upstreamFetch = vi.fn<FetchLike>().mockResolvedValue(new Response('bad gateway', { status: 502 }));

    const methodRes = await handleRequest(
      new Request('https://kb.ddonts.com/blog/test/-/search/results.json', { method: 'POST' }),
      env,
      upstreamFetch,
    );
    expect(methodRes.status).toBe(405);
    expect(methodRes.headers.get('allow')).toBe('GET, HEAD');
    expect(upstreamFetch).not.toHaveBeenCalled();

    const failRes = await handleRequest(
      new Request('https://kb.ddonts.com/blog/test/-/search/results.json?q=test'),
      env,
      upstreamFetch,
    );
    expect(failRes.status).toBe(503);
    expect(failRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await failRes.json()).toEqual({ message: '暂时无法搜索，请稍后重试。' });
  });

  it('returns standalone 503 HTML error page when blog upstream is unavailable', async () => {
    const { env } = createMockAssets({});
    const upstreamFetch = vi.fn<FetchLike>().mockRejectedValue(new Error('tunnel down'));

    const res = await handleRequest(new Request('https://kb.ddonts.com/blog/alpha/post-1'), env, upstreamFetch);

    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain('博客暂时不可用');
    expect(html).toContain('href="/blog/alpha"');
  });

  it('falls back non-browser client SPA requests to /index.html with main CSP', async () => {
    const { env, calls } = createMockAssets({
      '/index.html': {
        status: 200,
        body: '<!doctype html><html><body>app</body></html>',
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      },
    });

    const res = await handleRequest(new Request('https://kb.ddonts.com/captures'), env);
    expect(res.status).toBe(200);
    expect(calls).toEqual(['/captures', '/index.html']);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");

    const missingAssetRes = await handleRequest(new Request('https://kb.ddonts.com/assets/missing.js'), env);
    expect(missingAssetRes.status).toBe(404);
  });
});
