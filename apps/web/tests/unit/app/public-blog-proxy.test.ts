import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { blogProxy } from '../../../blog-proxy';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn();
});

it('forwards blog pages, preview, resources and robots directly without credentials', async () => {
  const seen: { url: string | undefined; authorization: string | undefined; cookie: string | undefined }[] = [];
  const backend = createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization, cookie: req.headers.cookie });
    res
      .writeHead(req.url === '/blog/missing' ? 404 : 200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "frame-ancestors 'self'",
      })
      .end(`java:${req.url}`);
  });
  await new Promise<void>(resolve => backend.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise(resolve => backend.close(() => resolve())));
  const handler = blogProxy(`http://127.0.0.1:${(backend.address() as { port: number }).port}`);
  const web = createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
  await new Promise<void>(resolve => web.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise(resolve => web.close(() => resolve())));
  const base = `http://127.0.0.1:${(web.address() as { port: number }).port}`;
  for (const path of [
    '/blog/site/-/posts?page=2',
    '/blog-preview',
    '/blog-assets/a.js',
    '/robots.txt',
    '/blog/missing',
  ]) {
    const response = await fetch(base + path, {
      headers: { Authorization: 'Bearer private', Cookie: 'session=private' },
    });
    expect(response.status).toBe(path === '/blog/missing' ? 404 : 200);
    expect(await response.text()).toBe(`java:${path}`);
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
  }
  expect(seen.map(request => request.url)).toEqual([
    '/blog/site/-/posts?page=2',
    '/blog-preview',
    '/blog-assets/a.js',
    '/robots.txt',
    '/blog/missing',
  ]);
  for (const request of seen) {
    expect(request.authorization).toBeUndefined();
    expect(request.cookie).toBeUndefined();
  }
});

it('proxies the public search JSON to Java without application credentials', async () => {
  let headers: Record<string, unknown> = {};
  let requestUrl = '';
  const backend = createServer((req, res) => {
    headers = req.headers;
    requestUrl = req.url ?? '';
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"items":[]}');
  });
  await new Promise<void>(resolve => backend.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise(resolve => backend.close(() => resolve())));
  const backendPort = (backend.address() as { port: number }).port;
  const handler = blogProxy(`http://127.0.0.1:${backendPort}`);
  const web = createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
  await new Promise<void>(resolve => web.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise(resolve => web.close(() => resolve())));
  const url = `http://127.0.0.1:${(web.address() as { port: number }).port}/blog/site/-/search/results.json?q=abc`;
  const response = await fetch(url, { headers: { Authorization: 'Bearer private', Cookie: 'session=private' } });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ items: [] });
  expect(requestUrl).toBe('/blog/site/-/search/results.json?q=abc');
  expect(headers.authorization).toBeUndefined();
  expect(headers.cookie).toBeUndefined();
  expect((await fetch(url, { method: 'HEAD' })).status).toBe(200);
  expect((await fetch(url, { method: 'POST' })).status).toBe(405);
});

it('returns JSON when the public search backend is unavailable', async () => {
  const handler = blogProxy('http://127.0.0.1:1');
  const web = createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
  await new Promise<void>(resolve => web.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise(resolve => web.close(() => resolve())));
  const response = await fetch(
    `http://127.0.0.1:${(web.address() as { port: number }).port}/blog/site/-/search/results.json?q=x`,
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ message: '暂时无法搜索，请稍后重试。' });
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
});
