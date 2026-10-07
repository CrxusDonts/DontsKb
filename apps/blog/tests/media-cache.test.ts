import type { APIContext } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../src/pages/media/[ownerId]/[version]/[key]';
import { onRequest } from '../src/middleware';

vi.mock('astro:middleware', () => ({ defineMiddleware: (handler: unknown) => handler }));

const path = '/media/11111111-1111-4111-8111-111111111111/1/22222222-2222-4222-8222-222222222222';
const etag = '"image-version"';
const context = (pathname = path) =>
  ({
    params: {
      ownerId: '11111111-1111-4111-8111-111111111111',
      version: '1',
      key: '22222222-2222-4222-8222-222222222222',
    },
    request: new Request(`https://blog.example${pathname}`, { headers: { 'If-None-Match': etag } }),
    url: new URL(`https://blog.example${pathname}`),
    clientAddress: '127.0.0.1',
  }) as unknown as APIContext;

async function throughMiddleware(context: APIContext, next: () => Promise<Response>) {
  const response = await onRequest(context, next);
  if (!(response instanceof Response)) throw new Error('Middleware did not return a response');
  return response;
}

afterEach(() => vi.unstubAllGlobals());
describe('blog media cache', () => {
  it.each([
    { status: 200, cache: 'private, max-age=86400' },
    { status: 304, cache: 'private, max-age=86400' },
    { status: 200, cache: 'private, no-cache' },
    { status: 304, cache: 'private, no-cache' },
  ])('preserves image validators and cache headers ($status, $cache)', async ({ status, cache }) => {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(status === 304 ? null : 'avatar', {
          status,
          headers: { 'Cache-Control': cache, ETag: etag, 'Content-Type': 'image/png' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const response = await throughMiddleware(context(), async () => GET(context()));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe(cache);
    expect(response.headers.get('ETag')).toBe(etag);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('If-None-Match')).toBe(etag);
    expect(await response.text()).toBe(status === 304 ? '' : 'avatar');
  });
  it('keeps download media uncached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('article', { headers: { 'Cache-Control': 'no-store' } })),
    );
    const response = await throughMiddleware(context(), async () => GET(context()));
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it.each(['private, max-age=86400', 'private, no-cache'])(
    'keeps withdrawn media and other pages uncached (%s)',
    async cache => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 404 })),
      );
      const missing = await throughMiddleware(context(), async () => GET(context()));
      expect(missing.status).toBe(404);
      expect(missing.headers.get('Cache-Control')).toBe('no-store');
      const page = await throughMiddleware(
        context('/'),
        async () => new Response('page', { headers: { 'Cache-Control': cache } }),
      );
      expect(page.headers.get('Cache-Control')).toBe('no-store');
    },
  );
});
