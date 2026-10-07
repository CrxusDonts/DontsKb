import type { APIRoute } from 'astro';
import { BlogReadError } from '../../../../lib/api';
import { visitorHeaders } from '../../../../lib/visit';
export const GET: APIRoute = async ({ params, request }) => {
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
    const upstreamHeaders = new Headers(visitorHeaders());
    const validator = request.headers.get('If-None-Match');
    if (validator) upstreamHeaders.set('If-None-Match', validator);
    const response = await fetch(url, {
      headers: upstreamHeaders,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) throw new BlogReadError(404);
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const cacheControl = response.headers.get('Cache-Control');
    if (cacheControl === 'private, max-age=86400' || cacheControl === 'private, no-cache') {
      headers.set('Cache-Control', cacheControl);
      const etag = response.headers.get('ETag');
      if (etag) headers.set('ETag', etag);
      if (response.status === 304) return new Response(null, { status: 304, headers });
    }
    if (!response.ok || Number(response.headers.get('Content-Length') ?? 0) > 20 * 1024 * 1024)
      throw new BlogReadError(503);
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
