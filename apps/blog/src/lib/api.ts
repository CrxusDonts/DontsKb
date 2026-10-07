import { createApiClient, type components } from '@dontskb/api-client';
import { visitorHeaders } from './visit';
export class BlogReadError extends Error {
  constructor(readonly status: 404 | 503) {
    super(status === 404 ? '页面尚未发布或已撤回' : '博客暂时无法读取，请稍后重试');
  }
}
type Schemas = components['schemas'];
type Summary = Schemas['BlogPostSummaryDto'];
const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const strings = (value: Record<string, unknown>, keys: string[]) => keys.every(key => typeof value[key] === 'string');
const slugValid = (value: unknown) => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const uuidValid = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const tagValid = (value: unknown) => object(value) && strings(value, ['name', 'slug']) && slugValid(value.slug);
function summaryValid(value: unknown): boolean {
  return (
    object(value) &&
    strings(value, ['id', 'slug', 'title', 'summary', 'publishedAt', 'updatedAt']) &&
    slugValid(value.slug) &&
    Number.isFinite(Date.parse(String(value.publishedAt))) &&
    Number.isFinite(Date.parse(String(value.updatedAt))) &&
    typeof value.pinned === 'boolean' &&
    (value.cover === null || typeof value.cover === 'string') &&
    typeof value.readingMinutes === 'number' &&
    Number.isFinite(value.readingMinutes) &&
    Array.isArray(value.tags) &&
    value.tags.every(tagValid)
  );
}
function pageValid(value: unknown): boolean {
  return (
    object(value) &&
    Array.isArray(value.items) &&
    value.items.length <= 50 &&
    value.items.every(summaryValid) &&
    Number.isInteger(value.total) &&
    Number(value.total) >= 0 &&
    Number.isInteger(value.page) &&
    Number(value.page) > 0
  );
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
  const signal = AbortSignal.timeout(6000);
  const client = createApiClient(base.origin, async input => {
    const request = input instanceof Request ? input : new Request(input);
    return fetcher(new URL(request.url), {
      method: request.method,
      headers: request.headers,
      redirect: 'error',
      cache: 'no-store',
      signal,
    });
  });
  const options = {
    redirect: 'error' as const,
    cache: 'no-store' as const,
    signal,
    headers: { Accept: 'application/json', ...visitorHeaders() },
  };
  async function read<T>(
    request: Promise<{ data?: T; response: Response }>,
    valid: (value: unknown) => boolean,
  ): Promise<T> {
    let abort: (() => void) | undefined;
    try {
      const result = await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          if (signal.aborted) reject(new BlogReadError(503));
          else {
            abort = () => reject(new BlogReadError(503));
            signal.addEventListener('abort', abort, { once: true });
          }
        }),
      ]);
      if (result.response.status === 404) throw new BlogReadError(404);
      if (!result.response.ok || !valid(result.data)) throw new BlogReadError(503);
      return result.data!;
    } catch (error) {
      if (error instanceof BlogReadError) throw error;
      throw new BlogReadError(503);
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
    }
  }
  return {
    site: () =>
      read(
        client.GET('/api/v1/public/blog/site', options),
        value =>
          object(value) &&
          value.rendererVersion === 1 &&
          strings(value, ['name', 'tagline', 'role', 'introduction', 'aboutHtml']) &&
          (value.avatar === null || typeof value.avatar === 'string') &&
          Array.isArray(value.links) &&
          value.links.every(link => object(link) && strings(link, ['label', 'url'])),
      ),
    post: (slug: string) =>
      read(
        client.GET('/api/v1/public/blog/posts/{slug}', { ...options, params: { path: { slug } } }),
        value =>
          summaryValid(value) &&
          object(value) &&
          value.rendererVersion === 1 &&
          typeof value.html === 'string' &&
          Array.isArray(value.headings) &&
          value.headings.every(h => object(h) && strings(h, ['anchor', 'title']) && Number.isInteger(h.level)),
      ),
    tags: () =>
      read(
        client.GET('/api/v1/public/blog/tags', options),
        value =>
          Array.isArray(value) && value.every(tag => tagValid(tag) && object(tag) && Number.isInteger(tag.count)),
      ),
    posts: (page = 1, tag?: string, query?: string) =>
      read(
        query
          ? client.GET('/api/v1/public/blog/search', { ...options, params: { query: { page, q: query } } })
          : client.GET('/api/v1/public/blog/posts', {
              ...options,
              params: { query: { page, ...(tag ? { tag } : {}) } },
            }),
        pageValid,
      ),
    archive: (page = 1) =>
      read(client.GET('/api/v1/public/blog/archive', { ...options, params: { query: { page } } }), pageValid),
    feed: () => read(client.GET('/api/v1/public/blog/feed', options), pageValid),
    sitemap: () =>
      read(
        client.GET('/api/v1/public/blog/sitemap', options),
        value =>
          Array.isArray(value) &&
          value.length <= 50000 &&
          value.every(
            range => object(range) && ['lower', 'upper'].every(key => range[key] === null || uuidValid(range[key])),
          ),
      ),
    sitemapEntries: (range: { lower?: string; upper?: string }) =>
      read(
        client.GET('/api/v1/public/blog/sitemap/entries', { ...options, params: { query: range } }),
        value =>
          Array.isArray(value) &&
          value.length <= 1000 &&
          value.every(
            entry =>
              object(entry) &&
              strings(entry, ['slug', 'updatedAt']) &&
              slugValid(entry.slug) &&
              Number.isFinite(Date.parse(String(entry.updatedAt))),
          ),
      ),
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
export const xmlEscape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[value]!,
  );
export function feedXml(origin: string, name: string, posts: Summary[]) {
  return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>${xmlEscape(name)}</title><link>${xmlEscape(origin)}</link><description>${xmlEscape(name)}</description>${posts.map(post => `<item><title>${xmlEscape(post.title)}</title><link>${xmlEscape(`${origin}/blog/${post.slug}`)}</link><guid isPermaLink="false">${xmlEscape(post.id)}</guid><description>${xmlEscape(post.summary)}</description><pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
}
