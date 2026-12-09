import { describe, expect, it, vi } from 'vitest';
import { type FetchLike, handleRequest, type WorkerEnv } from '../../../worker/index';

interface MockAssetEntry {
  status: number;
  body?: string | ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
}

function createMockAssets(map: Record<string, MockAssetEntry | ((req: Request) => Promise<Response> | Response)>): {
  env: WorkerEnv;
  calls: Array<{ pathname: string; method: string; headers: Headers }>;
} {
  const calls: Array<{ pathname: string; method: string; headers: Headers }> = [];
  const env: WorkerEnv = {
    ASSETS: {
      async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
        const req = input instanceof Request ? input : new Request(input, init);
        const { pathname } = new URL(req.url);
        calls.push({ pathname, method: req.method, headers: new Headers(req.headers) });
        const match = map[pathname];
        if (!match) {
          return new Response('Not Found', { status: 404 });
        }
        if (typeof match === 'function') {
          return await match(req);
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
  it('streams /api, /api/*, /health, and /health/* to upstream with credentials intact', async () => {
    const { env } = createMockAssets({});
    const capturedRequests: Request[] = [];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"ok":true}\n\n'));
        controller.close();
      },
    });
    const upstreamFetch: FetchLike = async input => {
      const req = input instanceof Request ? input : new Request(input);
      capturedRequests.push(req);
      if (new URL(req.url).pathname === '/api/v1/agent/stream') {
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify({ status: 'UP' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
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
    expect(capturedRequests[0]?.headers.get('authorization')).toBe('Bearer opaque-token');
    expect(capturedRequests[0]?.redirect).toBe('manual');

    // Exact /api and /health paths must also route to backend proxy.
    expect((await handleRequest(new Request('https://kb.ddonts.com/api'), env, upstreamFetch)).status).toBe(200);
    expect((await handleRequest(new Request('https://kb.ddonts.com/health'), env, upstreamFetch)).status).toBe(200);
  });

  it('converts Tunnel/Cloudflare HTML gateway errors to 502/504 JSON while preserving Java JSON and non-gateway statuses', async () => {
    const { env } = createMockAssets({});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      for (const status of [502, 503, 520, 521, 522, 523, 525, 526, 530]) {
        let cancelled = false;
        const upstreamFetch: FetchLike = async () =>
          new Response(
            new ReadableStream({
              cancel() {
                cancelled = true;
              },
            }),
            { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          );

        const res = await handleRequest(new Request('https://kb.ddonts.com/api/v1/documents'), env, upstreamFetch);
        expect(res.status).toBe(502);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(cancelled).toBe(true);
        expect(await res.json()).toEqual({
          code: 'upstream_unavailable',
          desc: '上游服务暂不可用',
          data: null,
        });
      }

      for (const status of [504, 524]) {
        let cancelled = false;
        const upstreamFetch: FetchLike = async () =>
          new Response(
            new ReadableStream({
              cancel() {
                cancelled = true;
              },
            }),
            { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          );

        const res = await handleRequest(
          new Request('https://kb.ddonts.com/api/v1/agent/skills/s1', { method: 'PUT' }),
          env,
          upstreamFetch,
        );
        expect(res.status).toBe(504);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(cancelled).toBe(true);
        expect(await res.json()).toEqual({
          code: 'upstream_timeout',
          desc: '服务器响应超时，请稍后刷新确认结果后重试',
          data: null,
        });

        const headTimeoutRes = await handleRequest(
          new Request('https://kb.ddonts.com/api/v1/agent/skills/s1', { method: 'HEAD' }),
          env,
          async () => new Response('<html>timeout</html>', { status, headers: { 'Content-Type': 'text/html' } }),
        );
        expect(headTimeoutRes.status).toBe(504);
        expect(headTimeoutRes.body).toBeNull();
      }

      // Non-gateway HTML/text statuses (e.g. 500, 519, 527) pass through untouched.
      for (const status of [500, 519, 527]) {
        const res = await handleRequest(new Request('https://kb.ddonts.com/api/v1/documents'), env, async () => {
          return new Response(`error ${status}`, {
            status,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        });
        expect(res.status).toBe(status);
        expect(await res.text()).toBe(`error ${status}`);
      }

      // Legitimate Java /health/ready 503 JSON must be preserved intact.
      const readyRes = await handleRequest(new Request('https://kb.ddonts.com/health/ready'), env, async () => {
        return new Response(JSON.stringify({ status: 'DOWN' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      });
      expect(readyRes.status).toBe(503);
      expect(await readyRes.json()).toEqual({ status: 'DOWN' });

      // Network failure + HEAD returns 502 with empty body and redacted structured log.
      const headFailRes = await handleRequest(
        new Request('https://kb.ddonts.com/health/ready?secret=ignored', {
          method: 'HEAD',
          headers: { Authorization: 'Bearer super-secret' },
        }),
        env,
        vi.fn<FetchLike>().mockRejectedValue(new Error('network error')),
      );
      expect(headFailRes.status).toBe(502);
      expect(headFailRes.body).toBeNull();
      expect(errorSpy).toHaveBeenCalled();
      for (const call of errorSpy.mock.calls) {
        const serialized = String(call[0]);
        expect(() => JSON.parse(serialized)).not.toThrow();
        expect(serialized).not.toContain('super-secret');
        expect(serialized).not.toContain('secret=ignored');
      }
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('strips Authorization, Cookie, and Set-Cookie on public blog routes and caches /robots.txt', async () => {
    const { env } = createMockAssets({});
    let capturedRequest: Request | null = null;
    const upstreamFetch: FetchLike = async input => {
      capturedRequest = input instanceof Request ? input : new Request(input);
      if (new URL(capturedRequest.url).pathname === '/robots.txt') {
        return new Response('User-agent: *\nDisallow: /blog-preview\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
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

    const robotsRes = await handleRequest(new Request('https://kb.ddonts.com/robots.txt'), env, upstreamFetch);
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(robotsRes.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('handles 204/205/304/HEAD empty bodies and normalizes 3xx Location headers safely', async () => {
    const { env } = createMockAssets({});

    // 204/205/304 with an upstream stream property must not throw TypeError and must cancel stream + omit body.
    for (const emptyStatus of [204, 205, 304]) {
      let assetStreamCancelled = false;
      const resEmpty = await handleRequest(new Request('https://kb.ddonts.com/blog-assets/app.js'), env, async () => {
        const stream = new ReadableStream({
          cancel() {
            assetStreamCancelled = true;
          },
        });
        const upstreamRes = new Response(null, { status: emptyStatus, headers: { ETag: '"v1"' } });
        Object.defineProperty(upstreamRes, 'body', { value: stream });
        return upstreamRes;
      });
      expect(resEmpty.status).toBe(emptyStatus);
      expect(resEmpty.body).toBeNull();
      expect(assetStreamCancelled).toBe(true);
      expect(resEmpty.headers.get('etag')).toBe('"v1"');
    }

    // Normalize leaked internal/http 3xx Location headers while keeping relative and same-origin https.
    const locationCases: Array<[string, string | null]> = [
      ['/blog/alpha/', '/blog/alpha/'],
      ['https://kb.ddonts.com/blog/alpha', 'https://kb.ddonts.com/blog/alpha'],
      ['http://kb.ddonts.com/blog/alpha?p=2', 'https://kb.ddonts.com/blog/alpha?p=2'],
      ['http://127.0.0.1:18080/blog/alpha', '/blog/alpha'],
      ['http://dontskb-java-api:8080/blog/alpha?tab=1', '/blog/alpha?tab=1'],
      ['http://evil.example.com/phish', null],
      ['javascript:alert(1)', null],
    ];

    for (const [upstreamLocation, expectedLocation] of locationCases) {
      const res = await handleRequest(
        new Request('https://kb.ddonts.com/blog/alpha'),
        env,
        async () => new Response(null, { status: 302, headers: { Location: upstreamLocation } }),
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe(expectedLocation);
    }
  });

  it('returns standalone 503 HTML error page (and null body for HEAD) when blog upstream is unavailable', async () => {
    const { env } = createMockAssets({});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const upstreamFetch = vi.fn<FetchLike>().mockRejectedValue(new Error('tunnel down'));

    try {
      const res = await handleRequest(new Request('https://kb.ddonts.com/blog/alpha/post-1'), env, upstreamFetch);

      expect(res.status).toBe(503);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-store');
      const html = await res.text();
      expect(html).toContain('博客暂时不可用');
      expect(html).toContain('href="/blog/alpha"');

      const headRes = await handleRequest(
        new Request('https://kb.ddonts.com/blog/alpha/post-1', { method: 'HEAD' }),
        env,
        upstreamFetch,
      );
      expect(headRes.status).toBe(503);
      expect(headRes.body).toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('proxies /s/* without credentials, adds share privacy headers, and serves standalone 503 without blog links', async () => {
    const { env } = createMockAssets({});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let capturedRequest: Request | null = null;
    try {
      const okRes = await handleRequest(
        new Request('https://kb.ddonts.com/s/AbCdEf0123456789_secretTokenValue0123456789', {
          headers: {
            Authorization: 'Bearer secret-token',
            Cookie: 'session=secret',
          },
        }),
        env,
        async input => {
          capturedRequest = input instanceof Request ? input : new Request(input);
          return new Response('<html><body>shared article</body></html>', {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Set-Cookie': 'leaked=1',
            },
          });
        },
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.text()).toContain('shared article');
      expect(new URL(capturedRequest!.url).pathname).toBe(
        '/api/v1/public/shares/AbCdEf0123456789_secretTokenValue0123456789',
      );
      expect(capturedRequest!.headers.get('authorization')).toBeNull();
      expect(capturedRequest!.headers.get('cookie')).toBeNull();
      expect(okRes.headers.get('set-cookie')).toBeNull();
      expect(okRes.headers.get('referrer-policy')).toBe('no-referrer');
      expect(okRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');

      const bareShareRes = await handleRequest(new Request('https://kb.ddonts.com/s'), env);
      expect(bareShareRes.status).toBe(404);
      expect(await bareShareRes.text()).toContain('分享链接无效或已过期');

      const downRes = await handleRequest(
        new Request('https://kb.ddonts.com/s/AbCdEf0123456789_secretTokenValue0123456789'),
        env,
        vi.fn<FetchLike>().mockRejectedValue(new Error('tunnel down')),
      );
      expect(downRes.status).toBe(503);
      expect(downRes.headers.get('cache-control')).toBe('no-store');
      expect(downRes.headers.get('referrer-policy')).toBe('no-referrer');
      expect(downRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      const downHtml = await downRes.text();
      expect(downHtml).toContain('分享页暂时不可用');
      expect(downHtml).not.toContain('/blog/');
      for (const call of errorSpy.mock.calls) {
        expect(String(call[0])).not.toContain('secretTokenValue');
      }
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('serves SPA fallback cleanly while rejecting /assets/*, non-document Sec-Fetch-Dest, and JSON-only Accept', async () => {
    const { env, calls } = createMockAssets({
      '/index.html': {
        status: 200,
        body: '<!doctype html><html><body>app</body></html>',
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      },
    });

    // Standard SPA route with Accept: */* and conditional/credential headers stripped on indexRequest.
    const res = await handleRequest(
      new Request('https://kb.ddonts.com/captures', {
        headers: {
          Accept: '*/*',
          Authorization: 'Bearer private-token',
          Cookie: 'session=abc',
          Range: 'bytes=0-10',
          'If-None-Match': '"etag-1"',
        },
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(calls.map(c => c.pathname)).toEqual(['/captures', '/index.html']);
    expect(calls[0]?.headers.get('authorization')).toBeNull();
    expect(calls[0]?.headers.get('cookie')).toBeNull();
    expect(calls[1]?.headers.get('authorization')).toBeNull();
    expect(calls[1]?.headers.get('cookie')).toBeNull();
    expect(calls[1]?.headers.get('range')).toBeNull();
    expect(calls[1]?.headers.get('if-none-match')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('content-security-policy')).not.toContain('ipc:');
    expect(res.headers.get('content-security-policy')).not.toContain('ipc.localhost');

    // Extensionless /assets/* and /assets/*.js must both return 404.
    expect((await handleRequest(new Request('https://kb.ddonts.com/assets'), env)).status).toBe(404);
    expect((await handleRequest(new Request('https://kb.ddonts.com/assets/missing'), env)).status).toBe(404);
    expect((await handleRequest(new Request('https://kb.ddonts.com/assets/missing.js'), env)).status).toBe(404);

    // Non-document Sec-Fetch-Dest and JSON-only Accept must return 404.
    for (const dest of ['script', 'style', 'image', 'font', 'worker', 'manifest']) {
      const destRes = await handleRequest(
        new Request('https://kb.ddonts.com/captures', { headers: { 'Sec-Fetch-Dest': dest } }),
        env,
      );
      expect(destRes.status).toBe(404);
    }
    const jsonAcceptRes = await handleRequest(
      new Request('https://kb.ddonts.com/captures', { headers: { Accept: 'application/json' } }),
      env,
    );
    expect(jsonAcceptRes.status).toBe(404);

    // HEAD on SPA fallback returns null body and cancels upstream stream.
    const headFallbackRes = await handleRequest(new Request('https://kb.ddonts.com/captures', { method: 'HEAD' }), env);
    expect(headFallbackRes.status).toBe(200);
    expect(headFallbackRes.body).toBeNull();
    expect(headFallbackRes.headers.get('content-security-policy')).toContain("default-src 'self'");
  });

  it('preserves 206/304 status from ASSETS and catches ASSETS.fetch failures with redacted logs', async () => {
    const { env: partialEnv } = createMockAssets({
      '/index.html': () =>
        new Response('<!doctype', {
          status: 206,
          headers: { 'Content-Type': 'text/html', 'Content-Range': 'bytes 0-8/100' },
        }),
    });
    const res206 = await handleRequest(new Request('https://kb.ddonts.com/documents/1'), partialEnv);
    expect(res206.status).toBe(206);
    expect(res206.headers.get('content-security-policy')).toContain("default-src 'self'");

    const { env: notModifiedEnv } = createMockAssets({
      '/index.html': () => new Response(null, { status: 304, headers: { ETag: '"index-v1"' } }),
    });
    const res304 = await handleRequest(new Request('https://kb.ddonts.com/documents/2'), notModifiedEnv);
    expect(res304.status).toBe(304);
    expect(res304.body).toBeNull();
    expect(res304.headers.get('cache-control')).toBe('no-cache');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const brokenEnv: WorkerEnv = {
        ASSETS: {
          async fetch() {
            throw new Error('assets binding unavailable');
          },
        },
      };
      const errRes = await handleRequest(new Request('https://kb.ddonts.com/captures'), brokenEnv);
      expect(errRes.status).toBe(503);
      expect(errRes.headers.get('cache-control')).toBe('no-store');
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
