import type { APIRoute } from 'astro';
import { BlogReadError, blogReader, publicOrigin, xmlEscape } from '../../../../lib/api';
export const GET: APIRoute = async ({ url, params }) => {
  const key = params.siteKey!;
  const reader = blogReader(key);
  const root = `${publicOrigin()}/blog/${key}`;
  const rawPage = url.searchParams.get('page');
  let body: string;
  if (rawPage !== null) {
    if (!/^[1-9][0-9]*$/.test(rawPage) || !Number.isSafeInteger(Number(rawPage))) throw new BlogReadError(404);
    const page = await reader.sitemapEntries(Number(rawPage));
    if (page.page > Math.max(1, Math.ceil(page.total / 100))) throw new BlogReadError(404);
    const entries = [
      ...(page.page === 1 ? [{ url: root, updatedAt: null }] : []),
      ...page.items.map(post => ({ url: `${root}/${post.slug}`, updatedAt: post.updatedAt })),
    ];
    body = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map(entry => `<url><loc>${xmlEscape(entry.url)}</loc>${entry.updatedAt ? `<lastmod>${xmlEscape(entry.updatedAt)}</lastmod>` : ''}</url>`).join('')}</urlset>`;
  } else {
    const page = await reader.posts();
    const pages = Math.max(1, Math.ceil(page.total / 100));
    if (pages > 50000) throw new BlogReadError(503);
    body = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: pages }, (_, index) => `<sitemap><loc>${xmlEscape(`${root}/-/sitemap.xml?page=${index + 1}`)}</loc></sitemap>`).join('')}</sitemapindex>`;
  }
  const xml = `<?xml version="1.0" encoding="utf-8"?>${body}`;
  if (Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) throw new BlogReadError(503);
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
