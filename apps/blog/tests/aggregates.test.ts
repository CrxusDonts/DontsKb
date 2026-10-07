import type { APIContext } from 'astro';
import { afterEach, expect, it, vi } from 'vitest';
import { GET as rss } from '../src/pages/rss.xml';
import { GET as sitemap } from '../src/pages/sitemap.xml';
import { createBlogReader } from '../src/lib/api';
const site = {
  name: 'Blog',
  tagline: '',
  role: '',
  introduction: '',
  aboutHtml: '',
  avatar: null,
  links: [],
  rendererVersion: 1,
};
const summary = {
  id: 'one',
  slug: 'one',
  title: 'One',
  summary: '',
  tags: [],
  pinned: false,
  cover: null,
  publishedAt: '2026-10-07T00:00:00Z',
  updatedAt: '2026-10-07T00:00:00Z',
  readingMinutes: 1,
};
afterEach(() => vi.unstubAllGlobals());
it('uses exactly site plus one bounded API request for each RSS, sitemap index and shard', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: URL) => {
    const path = input.pathname;
    calls.push(path);
    if (path.endsWith('/site')) return Response.json(site);
    if (path.endsWith('/feed')) return Response.json({ items: [summary], page: 1, total: 100005 });
    if (path.endsWith('/entries')) return Response.json([{ slug: 'one', updatedAt: summary.updatedAt }]);
    return Response.json([
      { lower: null, upper: '10000000-0000-4000-8000-000000000001' },
      { lower: '10000000-0000-4000-8000-000000000001', upper: null },
    ]);
  });
  const context = (query = '') => ({ url: new URL(`https://blog.example/sitemap.xml${query}`) }) as APIContext;
  expect(await (await rss(context())).text()).toContain('<item>');
  expect(calls.splice(0)).toHaveLength(2);
  const index = await (await sitemap(context())).text();
  expect(index).toContain('<sitemapindex');
  expect(index).toContain('&amp;upper=');
  expect(calls.splice(0)).toHaveLength(2);
  expect(await (await sitemap(context('?shard=1'))).text()).toContain('/blog/one');
  expect(calls).toHaveLength(2);
});
it('bounds a stalled JSON body with the same six-second reader deadline', async () => {
  const reader = createBlogReader('http://api:3000', async () => new Response(new ReadableStream({ start() {} })));
  await expect(reader.posts()).rejects.toMatchObject({ status: 503 });
}, 8000);
