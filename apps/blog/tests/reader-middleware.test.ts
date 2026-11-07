import type { APIContext } from 'astro';
import { expect, it, vi } from 'vitest';
import { BlogReadError } from '../src/lib/api';
import { onRequest } from '../src/middleware';

vi.mock('astro:middleware', () => ({ defineMiddleware: (handler: unknown) => handler }));
const context = {
  request: new Request('https://notes.example/blog/alice/missing'),
  url: new URL('https://notes.example/blog/alice/missing'),
  clientAddress: '127.0.0.1',
} as unknown as APIContext;
it('keeps reader errors uncached and returns to the same public site instead of the private workspace', async () => {
  const response = await onRequest(context, async () => {
    throw new BlogReadError(404);
  });
  expect(response).toBeInstanceOf(Response);
  if (!(response instanceof Response)) throw new Error('Missing response');
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).toContain('href="/blog/alice"');
});
