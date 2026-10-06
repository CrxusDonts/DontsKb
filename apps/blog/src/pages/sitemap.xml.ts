import type { APIRoute } from 'astro';
import { allPosts, blogReader, publicOrigin } from '../lib/api';
export const GET: APIRoute = async () => {
  await blogReader().site();
  const posts = await allPosts();
  const origin = publicOrigin();
  const urls = ['/', '/blog', '/about', '/archive', '/tags', ...posts.map(post => `/blog/${post.slug}`)];
  return new Response(
    `<?xml version="1.0" encoding="utf-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(path => `<url><loc>${origin.replace(/&/g, '&amp;')}${path}</loc></url>`).join('')}</urlset>`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
};
