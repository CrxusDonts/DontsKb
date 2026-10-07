import type { APIRoute } from 'astro';
import { BlogReadError, blogReader, publicOrigin, xmlEscape } from '../lib/api';
export const GET: APIRoute = async ({ url }) => {
  const reader = blogReader();
  const origin = publicOrigin();
  const shard = url.searchParams.has('shard');
  let body: string;
  if (shard) {
    const lower = url.searchParams.get('lower');
    const upper = url.searchParams.get('upper');
    const [, entries] = await Promise.all([
      reader.site(),
      reader.sitemapEntries({ ...(lower ? { lower } : {}), ...(upper ? { upper } : {}) }),
    ]);
    const paths = [
      ...(!lower ? ['/', '/blog', '/about', '/archive', '/tags'] : []),
      ...entries.map(post => `/blog/${post.slug}`),
    ];
    body = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path => `<url><loc>${xmlEscape(origin + path)}</loc></url>`).join('')}</urlset>`;
  } else {
    const [, ranges] = await Promise.all([reader.site(), reader.sitemap()]);
    body = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${ranges
      .map(range => {
        const params = new URLSearchParams({
          shard: '1',
          ...(range.lower ? { lower: range.lower } : {}),
          ...(range.upper ? { upper: range.upper } : {}),
        });
        return `<sitemap><loc>${xmlEscape(`${origin}/sitemap.xml?${params}`)}</loc></sitemap>`;
      })
      .join('')}</sitemapindex>`;
  }
  const xml = `<?xml version="1.0" encoding="utf-8"?>${body}`;
  if (Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) throw new BlogReadError(503);
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
