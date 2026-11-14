import type { APIContext } from 'astro';
import { afterEach, expect, it, vi } from 'vitest';
import { createBlogReader } from '../src/lib/api';
import { GET as rss } from '../src/pages/blog/[siteKey]/-/rss.xml.ts';
import { GET as sitemap } from '../src/pages/blog/[siteKey]/-/sitemap.xml.ts';

const site = {
  siteKey: 'alice',
  name: 'Blog',
  tagline: '',
  role: '',
  introduction: '',
  aboutHtml: '',
  links: [],
  version: 1,
};
const summary = {
  id: 'one',
  slug: 'one',
  title: 'One',
  summary: '',
  tags: [],
  pinned: false,
  publishedAt: '2026-10-07T00:00:00Z',
  updatedAt: '2026-10-07T00:00:00Z',
  readingMinutes: 1,
};
afterEach(() => vi.unstubAllGlobals());
it('reads bounded current public pages for an explicit site and emits correct frontend-origin RSS and sitemap links', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: URL) => {
    calls.push(input.pathname);
    return Response.json({
      code: 'success',
      desc: '成功',
      data: input.pathname.endsWith('/site') ? site : { items: [summary], page: 1, pageSize: 100, total: 205 },
    });
  });
  const context = (query = '') =>
    ({
      url: new URL(`https://blog.example/blog/alice/-/sitemap.xml${query}`),
      params: { siteKey: 'alice' },
    }) as unknown as APIContext;
  expect(await (await rss(context())).text()).toContain('/blog/alice/one');
  expect(calls.splice(0)).toHaveLength(2);
  const index = await (await sitemap(context())).text();
  expect(index).toContain('<sitemapindex');
  expect(index).toContain('/blog/alice/-/sitemap.xml?page=3');
  expect(calls.splice(0)).toHaveLength(1);
  expect(await (await sitemap(context('?page=1'))).text()).toContain('/blog/alice/one');
  expect(calls).toHaveLength(1);
});
it('bounds a stalled JSON body with the same six-second reader deadline', async () => {
  const reader = createBlogReader(
    'http://api:8080',
    'alice',
    async () => new Response(new ReadableStream({ start() {} })),
  );
  await expect(reader.posts()).rejects.toMatchObject({ status: 503 });
}, 8000);
