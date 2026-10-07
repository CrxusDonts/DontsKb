import { defineMiddleware } from 'astro:middleware';
import { isIP } from 'node:net';
import { BlogReadError } from './lib/api';
import { internalPeer, withVisit } from './lib/visit';
export const onRequest = defineMiddleware(async (context, next) => {
  try {
    const forwarded = context.request.headers.get('X-DontsKb-Blog-Visitor') ?? '';
    const visitor = internalPeer(context.clientAddress) && isIP(forwarded) ? forwarded : context.clientAddress;
    const response = await withVisit(context.url.pathname === '/health' ? 'health' : visitor, next);
    if (
      !context.url.pathname.startsWith('/media/') ||
      ![200, 304].includes(response.status) ||
      !['private, max-age=86400', 'private, no-cache'].includes(response.headers.get('Cache-Control') ?? '')
    )
      response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    return response;
  } catch (error) {
    if (!(error instanceof BlogReadError)) throw error;
    return new Response(
      `<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width"><title>${error.status}</title><style>body{font:18px system-ui;background:#eef4f7;color:#26333c;max-width:640px;margin:20vh auto;padding:24px}a{color:inherit}</style><h1>${error.status}</h1><p>${error.message}</p><a href="/">返回首页</a></html>`,
      {
        status: error.status,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          ...(error.status === 503 ? { 'Retry-After': '60' } : {}),
        },
      },
    );
  }
});
