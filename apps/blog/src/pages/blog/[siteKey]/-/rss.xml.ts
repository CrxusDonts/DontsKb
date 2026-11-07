import type { APIRoute } from 'astro';
import { blogReader, feedXml, publicOrigin } from '../../../../lib/api';
export const GET: APIRoute = async ({ params }) => {
  const reader = blogReader(params.siteKey);
  const [site, page] = await Promise.all([reader.site(), reader.feed()]);
  return new Response(feedXml(publicOrigin(), site.name, page.items, site.siteKey), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
