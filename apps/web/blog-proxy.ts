import { request } from 'node:http';
import { request as requestHttps } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { blogErrorPage } from './blog-error-page';

// The public reader is served by Java. Never forward the workspace's credentials.
export function blogProxy(backend: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const blog = path === '/blog' || path.startsWith('/blog/');
    const preview = path === '/blog-preview' || path.startsWith('/blog-preview/');
    const assets = path.startsWith('/blog-assets/');
    if (!blog && !preview && !assets && path !== '/robots.txt') return next();
    const search = /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*\/-\/search\/results\.json$/.test(path);
    if (search && req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const headers = { ...req.headers };
    delete headers.authorization;
    delete headers.cookie;
    delete headers.host;
    const target = new URL(`${url.pathname}${url.search}`, backend);
    const upstream = (target.protocol === 'https:' ? requestHttps : request)(
      target,
      {
        method: req.method,
        headers,
        timeout: 5000,
      },
      response => {
        const responseHeaders = { ...response.headers };
        delete responseHeaders['set-cookie'];
        res.writeHead(response.statusCode ?? 502, responseHeaders);
        response.pipe(res);
      },
    );
    upstream.on('timeout', () => upstream.destroy());
    upstream.on('error', () => {
      if (res.headersSent) return res.destroy();
      if (search) {
        res.writeHead(503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify({ message: '暂时无法搜索，请稍后重试。' }));
      } else {
        const key = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)/.exec(path)?.[1];
        res.writeHead(503, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(blogErrorPage(503, key ? `/blog/${key}` : '/'));
      }
    });
    req.pipe(upstream);
  };
}
