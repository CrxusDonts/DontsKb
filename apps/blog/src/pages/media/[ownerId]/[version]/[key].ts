import type { APIRoute } from 'astro';
import { BlogReadError } from '../../../../lib/api';
import { visitorHeaders } from '../../../../lib/visit';
export const GET: APIRoute = async ({ params }) => {
  if (
    !/^[a-f0-9-]{36}$/.test(params.ownerId ?? '') ||
    !/^[1-9][0-9]{0,8}$/.test(params.version ?? '') ||
    !/^[a-f0-9-]{36}$/.test(params.key ?? '')
  )
    throw new BlogReadError(404);
  try {
    const url = new URL(
      `/api/v1/public/blog/media/${params.ownerId}/${params.version}/${params.key}`,
      process.env.BLOG_API_ORIGIN ?? 'http://api:3000',
    );
    const response = await fetch(url, {
      headers: visitorHeaders(),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) throw new BlogReadError(404);
    if (!response.ok || Number(response.headers.get('Content-Length') ?? 0) > 20 * 1024 * 1024)
      throw new BlogReadError(503);
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    for (const name of ['Content-Type', 'Content-Length', 'Content-Disposition']) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(response.body, { headers });
  } catch (error) {
    if (error instanceof BlogReadError) throw error;
    throw new BlogReadError(503);
  }
};
