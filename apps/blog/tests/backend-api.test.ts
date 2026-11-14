import { expect, it } from 'vitest';
import { createBlogReader } from '../src/lib/api';

const summary = {
  id: 'post-1',
  slug: 'hello',
  title: 'Hello',
  summary: '',
  tags: [],
  pinned: false,
  publishedAt: '2026-11-07T00:00:00Z',
  updatedAt: '2026-11-07T00:00:00Z',
  readingMinutes: 1,
};
it('reads an explicit site through the backend envelope and flattens the real article payload for existing reading components', async () => {
  const requests: { url: string; options?: RequestInit }[] = [];
  const reader = createBlogReader('http://api:8080', 'alice', async (input, options) => {
    requests.push({ url: String(input), ...(options ? { options } : {}) });
    return Response.json({
      code: 'success',
      desc: '成功',
      data: { summary, html: '<p>Actual public HTML</p>', headings: [], downloads: [], version: 2 },
    });
  });
  const post = await reader.post('hello');
  expect(post.title).toBe('Hello');
  expect(post.html).toContain('Actual public HTML');
  expect(post.version).toBe(2);
  expect(requests[0]!.url).toBe('http://api:8080/api/v1/public/blog/alice/posts/hello');
  const headers = new Headers(requests[0]!.options?.headers);
  expect(headers.has('Authorization')).toBe(false);
  expect(headers.has('Cookie')).toBe(false);
  expect(requests[0]!.options).toMatchObject({ redirect: 'error', cache: 'no-store', credentials: 'omit' });
});
it('uses real public tag pagination totals and refuses missing or malformed success bodies', async () => {
  const reader = createBlogReader('http://api:8080', 'alice', async () =>
    Response.json({
      code: 'success',
      desc: '成功',
      data: { items: [{ name: 'Java', slug: 'java', count: 2 }], total: 101, page: 2, pageSize: 50 },
    }),
  );
  expect((await reader.tags(2)).total).toBe(101);
  const missing = createBlogReader('http://api:8080', 'alice', async () => new Response('', { status: 404 }));
  await expect(missing.site()).rejects.toMatchObject({ status: 404 });
  const malformed = createBlogReader('http://api:8080', 'alice', async () =>
    Response.json({ code: 'success', desc: '成功', data: { items: [{}], page: 1, total: 1, pageSize: 20 } }),
  );
  await expect(malformed.posts()).rejects.toMatchObject({ status: 503 });
});
it('rejects invalid site identifiers before making any network request', () => {
  expect(() => createBlogReader('http://api:8080', '../alice')).toThrow();
  expect(() => createBlogReader('http://user:secret@api:8080', 'alice')).toThrow();
});
