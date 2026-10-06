import type { BlogPage, BlogPost, BlogPostSummary, BlogSite, BlogTag } from '@dontskb/blog-content';
import { visitorHeaders } from './visit';
export class BlogReadError extends Error {
  constructor(readonly status: 404 | 503) {
    super(status === 404 ? '页面尚未发布或已撤回' : '博客暂时无法读取，请稍后重试');
  }
}
export function createBlogReader(origin: string, fetcher: typeof fetch = fetch) {
  const base = new URL(origin);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  )
    throw new Error('BLOG_API_ORIGIN 必须是内部服务 origin');
  async function read<T>(path: string, params?: URLSearchParams): Promise<T> {
    const url = new URL(`/api/v1/public/blog/${path}`, base);
    if (params) url.search = params.toString();
    try {
      const response = await fetcher(url, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
        headers: { Accept: 'application/json', ...visitorHeaders() },
      });
      if (response.status === 404) throw new BlogReadError(404);
      if (!response.ok) throw new BlogReadError(503);
      const value: unknown = await response.json();
      if (!value || typeof value !== 'object') throw new BlogReadError(503);
      if (
        (path === 'site' || path.startsWith('posts/')) &&
        (!('rendererVersion' in value) || value.rendererVersion !== 1)
      )
        throw new BlogReadError(503);
      if (
        (path === 'posts' || path === 'search') &&
        (!('items' in value) || !Array.isArray(value.items) || !('total' in value) || typeof value.total !== 'number')
      )
        throw new BlogReadError(503);
      if (path === 'tags' && !Array.isArray(value)) throw new BlogReadError(503);
      return value as T;
    } catch (error) {
      if (error instanceof BlogReadError) throw error;
      throw new BlogReadError(503);
    }
  }
  return {
    site: () => read<BlogSite>('site'),
    post: (slug: string) => read<BlogPost>(`posts/${encodeURIComponent(slug)}`),
    tags: () => read<(BlogTag & { count: number })[]>('tags'),
    posts: (page = 1, tag?: string, query?: string) => {
      const params = new URLSearchParams({ page: String(page) });
      if (tag) params.set('tag', tag);
      if (query) params.set('q', query);
      return read<BlogPage>(query ? 'search' : 'posts', params);
    },
  };
}
export const blogReader = () => createBlogReader(process.env.BLOG_API_ORIGIN ?? 'http://api:3000');
export function publicOrigin(): string {
  const url = new URL(process.env.BLOG_ORIGIN ?? 'http://localhost:4321');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new BlogReadError(503);
  return url.origin;
}
export async function allPosts(): Promise<BlogPostSummary[]> {
  const reader = blogReader();
  const first = await reader.posts();
  const items = [...first.items];
  if (first.total > 10_000) throw new BlogReadError(503);
  for (let page = 2; page <= Math.ceil(first.total / 20); page++) items.push(...(await reader.posts(page)).items);
  return items;
}
const xmlEscape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[value]!,
  );
export function feedXml(origin: string, name: string, posts: BlogPostSummary[]) {
  return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>${xmlEscape(name)}</title><link>${xmlEscape(origin)}</link><description>${xmlEscape(name)}</description>${posts.map(post => `<item><title>${xmlEscape(post.title)}</title><link>${xmlEscape(`${origin}/blog/${post.slug}`)}</link><guid isPermaLink="false">${xmlEscape(post.id)}</guid><description>${xmlEscape(post.summary)}</description><pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
}
