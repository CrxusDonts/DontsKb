import type { APIRoute } from 'astro';
import { publicOrigin } from '../lib/api';
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nDisallow: /preview\nSitemap: ${publicOrigin()}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
