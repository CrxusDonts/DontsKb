import { describe, expect, it } from 'vitest';
import { BlogReadError, createBlogReader, feedXml } from '../src/lib/api';

describe('anonymous blog reader', () => {
  it('distinguishes missing content from an unavailable service, refusing redirects and cached reads', async () => {
    let options: RequestInit | undefined;
    const reader = createBlogReader('http://api:3000', async (_url, init) => {
      options = init;
      return new Response('{}', { status: 503 });
    });
    await expect(reader.site()).rejects.toMatchObject({ status: 503 });
    expect(options).toMatchObject({ redirect: 'error', cache: 'no-store' });
    await expect(
      createBlogReader('http://api:3000', async () => new Response('not a JSON error body', { status: 404 })).post(
        'missing',
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createBlogReader('http://api:3000', async () => new Response('not json')).site(),
    ).rejects.toBeInstanceOf(BlogReadError);
  });
  it('bounds queries and constructs escaped stable feed identities from public content', async () => {
    let url = '';
    const reader = createBlogReader('http://api:3000', async input => {
      url = String(input);
      return Response.json({ items: [], page: 1, total: 0 });
    });
    await reader.posts(1, undefined, '中文');
    expect(new URL(url).pathname).toBe('/api/v1/public/blog/search');
    expect(new URL(url).searchParams.get('q')).toBe('中文');
    expect(() => createBlogReader('http://user:secret@api:3000')).toThrow();
    const xml = feedXml('https://blog.example', 'A & B', [
      {
        id: 'public',
        slug: 'hello',
        title: '<hello>',
        summary: 'a & b',
        tags: [],
        pinned: false,
        cover: null,
        publishedAt: '2026-10-06T00:00:00Z',
        updatedAt: '2026-10-06T01:00:00Z',
        readingMinutes: 1,
      },
    ]);
    expect(xml).toContain('<guid isPermaLink="false">public</guid>');
    expect(xml).toContain('https://blog.example/blog/hello');
    expect(xml).toContain('&lt;hello&gt;');
  });
});

it('shares one deadline across reads and refuses malformed list entries', async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const reader = createBlogReader('http://api:3000', async (_url, init) => {
    signals.push(init?.signal);
    return Response.json({ items: [], page: 1, total: 0 });
  });
  await reader.posts();
  await reader.posts(2);
  expect(signals[0]).toBe(signals[1]);
  const malformed = createBlogReader('http://api:3000', async () =>
    Response.json({ items: [{ slug: 4 }], page: 1, total: 1 }),
  );
  await expect(malformed.posts()).rejects.toMatchObject({ status: 503 });
});
