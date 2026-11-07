import { type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { visitorHeaders } from './visit';

type Schemas = BackendComponents['schemas'];
export type BlogSite = Omit<Schemas['PublicBlogSite'], 'avatar'> & { avatar: string | null };
export type BlogPostSummary = Omit<Schemas['PublicBlogSummary'], 'cover'> & { cover: string | null };
export type BlogPost = BlogPostSummary & Omit<Schemas['PublicBlogPost'], 'summary'>;
export class BlogReadError extends Error {
  constructor(readonly status: 404 | 503) {
    super(status === 404 ? '页面尚未发布或已撤回' : '博客暂时无法读取，请稍后重试');
  }
}
const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const strings = (value: Record<string, unknown>, keys: string[]) => keys.every(key => typeof value[key] === 'string');
const slugValid = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const tagValid = (value: unknown) => object(value) && strings(value, ['name', 'slug']) && slugValid(value.slug);
function summaryValid(value: unknown): boolean {
  return (
    object(value) &&
    strings(value, ['id', 'slug', 'title', 'summary', 'publishedAt', 'updatedAt']) &&
    slugValid(value.slug) &&
    Number.isFinite(Date.parse(String(value.publishedAt))) &&
    Number.isFinite(Date.parse(String(value.updatedAt))) &&
    typeof value.pinned === 'boolean' &&
    (value.cover == null || typeof value.cover === 'string') &&
    typeof value.readingMinutes === 'number' &&
    Number.isFinite(value.readingMinutes) &&
    Array.isArray(value.tags) &&
    value.tags.every(tagValid)
  );
}
function pageValid(value: unknown, item: (entry: unknown) => boolean = summaryValid): boolean {
  return (
    object(value) &&
    Array.isArray(value.items) &&
    value.items.length <= 100 &&
    value.items.every(item) &&
    Number.isInteger(value.total) &&
    Number(value.total) >= 0 &&
    Number.isInteger(value.page) &&
    Number(value.page) > 0 &&
    Number.isInteger(value.pageSize) &&
    Number(value.pageSize) > 0 &&
    Number(value.pageSize) <= 100
  );
}
function publicSummary(value: Schemas['PublicBlogSummary']): BlogPostSummary {
  return { ...value, cover: value.cover ?? null };
}
export function createBlogReader(origin: string, siteKey: string, fetcher: typeof fetch = fetch) {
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
  if (!slugValid(siteKey)) throw new BlogReadError(404);
  const signal = AbortSignal.timeout(6000);
  const client = createBackendClient(base.origin, async input => {
    const request = input instanceof Request ? input : new Request(input);
    const headers = new Headers({ Accept: 'application/json', ...visitorHeaders() });
    return fetcher(new URL(request.url), {
      method: request.method,
      headers,
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
  });
  async function read<T>(
    request: Promise<{ data?: T; error?: unknown; response: Response }>,
    valid: (value: unknown) => boolean,
  ) {
    let abort: (() => void) | undefined;
    try {
      const result = await Promise.race([
        request,
        new Promise<never>((_resolve, reject) => {
          if (signal.aborted) reject(new BlogReadError(503));
          else {
            abort = () => reject(new BlogReadError(503));
            signal.addEventListener('abort', abort, { once: true });
          }
        }),
      ]);
      if (result.response.status === 404) throw new BlogReadError(404);
      const data = backendData(result);
      if (!valid(data)) throw new BlogReadError(503);
      return data;
    } catch (error) {
      if (error instanceof BlogReadError) throw error;
      throw new BlogReadError(503);
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
    }
  }
  const path = { siteKey };
  return {
    async site(): Promise<BlogSite> {
      const site = await read(
        client.GET('/api/v1/public/blog/{siteKey}/site', { params: { path } }),
        value =>
          object(value) &&
          strings(value, ['siteKey', 'name', 'tagline', 'role', 'introduction', 'aboutHtml']) &&
          (value.avatar == null || typeof value.avatar === 'string') &&
          Array.isArray(value.links) &&
          value.links.every(link => object(link) && strings(link, ['label', 'url'])),
      );
      return { ...site, avatar: site.avatar ?? null };
    },
    async post(slug: string): Promise<BlogPost> {
      if (!slugValid(slug)) throw new BlogReadError(404);
      const post = await read(
        client.GET('/api/v1/public/blog/{siteKey}/posts/{slug}', { params: { path: { ...path, slug } } }),
        value =>
          object(value) &&
          summaryValid(value.summary) &&
          typeof value.html === 'string' &&
          Array.isArray(value.headings) &&
          value.headings.every(
            heading => object(heading) && strings(heading, ['anchor', 'title']) && Number.isInteger(heading.level),
          ) &&
          Array.isArray(value.downloads),
      );
      return {
        ...publicSummary(post.summary),
        html: post.html,
        headings: post.headings,
        downloads: post.downloads,
        version: post.version,
      };
    },
    async tags(page = 1) {
      return read(
        client.GET('/api/v1/public/blog/{siteKey}/tags', { params: { path, query: { page, pageSize: 50 } } }),
        value => pageValid(value, tag => tagValid(tag) && object(tag) && Number.isInteger(tag.count)),
      );
    },
    async posts(page = 1, tag?: string, query?: string) {
      const result = await read(
        query
          ? client.GET('/api/v1/public/blog/{siteKey}/search', { params: { path, query: { page, q: query } } })
          : client.GET('/api/v1/public/blog/{siteKey}/posts', {
              params: { path, query: { page, ...(tag ? { tag } : {}) } },
            }),
        pageValid,
      );
      return { ...result, items: result.items.map(publicSummary) };
    },
    async archive(page = 1) {
      const result = await read(
        client.GET('/api/v1/public/blog/{siteKey}/archive', { params: { path, query: { page } } }),
        pageValid,
      );
      return { ...result, items: result.items.map(publicSummary) };
    },
    async feed() {
      const result = await read(client.GET('/api/v1/public/blog/{siteKey}/feed', { params: { path } }), pageValid);
      return { ...result, items: result.items.map(publicSummary) };
    },
    async sitemapEntries(page = 1) {
      const result = await read(
        client.GET('/api/v1/public/blog/{siteKey}/posts', { params: { path, query: { page, pageSize: 100 } } }),
        pageValid,
      );
      return { ...result, items: result.items.map(publicSummary) };
    },
  };
}
export const blogReader = (siteKey: string | undefined) =>
  createBlogReader(process.env.BLOG_API_ORIGIN ?? 'http://127.0.0.1:8080', siteKey ?? '');
export function publicOrigin(): string {
  const url = new URL(process.env.BLOG_ORIGIN ?? 'http://localhost:5173');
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
export function feedXml(origin: string, name: string, posts: BlogPostSummary[], siteKey: string) {
  return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>${xmlEscape(name)}</title><link>${xmlEscape(`${origin}/blog/${siteKey}`)}</link><description>${xmlEscape(name)}</description>${posts.map(post => `<item><title>${xmlEscape(post.title)}</title><link>${xmlEscape(`${origin}/blog/${siteKey}/${post.slug}`)}</link><guid isPermaLink="false">${xmlEscape(post.id)}</guid><description>${xmlEscape(post.summary)}</description><pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
}
