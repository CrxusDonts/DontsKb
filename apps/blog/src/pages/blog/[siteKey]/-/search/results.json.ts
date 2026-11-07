import type { APIRoute } from 'astro';
import { BlogReadError, blogReader } from '../../../../../lib/api';

export const GET: APIRoute = async ({ url, params }) => {
  const query = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const rawPage = Number(url.searchParams.get('page') ?? '1');
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 10_000) : 1;
  const headers = { 'Cache-Control': 'no-store' };
  if (!query) return Response.json({ items: [], page, total: 0 }, { headers });
  try {
    const result = await blogReader(params.siteKey).posts(page, undefined, query);
    return Response.json(result, { headers });
  } catch (error) {
    if (!(error instanceof BlogReadError)) throw error;
    return Response.json({ message: '暂时无法搜索，请稍后重试。' }, { status: 503, headers });
  }
};
