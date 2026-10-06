import type { APIRoute } from 'astro';
import { allPosts, blogReader, feedXml, publicOrigin } from '../lib/api';
export const GET: APIRoute = async () => {
  const [site, posts] = await Promise.all([blogReader().site(), allPosts()]);
  return new Response(feedXml(publicOrigin(), site.name, posts), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
