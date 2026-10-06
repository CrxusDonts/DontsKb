import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { article, site, summary } from '../tests/public-fixture.mjs';

const api = createServer((request, response) => {
  response.setHeader('Content-Type', 'application/json');
  const path = new URL(request.url, 'http://fixture').pathname.replace('/api/v1/public/blog/', '');
  if (path === 'site') response.end(JSON.stringify(site));
  else if (path === 'posts' || path === 'search') response.end(JSON.stringify({ items: [summary], page: 1, total: 1 }));
  else if (path === 'tags') response.end(JSON.stringify([{ ...summary.tags[0], count: 1 }]));
  else if (path === `posts/${summary.slug}`) response.end(JSON.stringify(article));
  else response.writeHead(404).end('{}');
});
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['dist/server/entry.mjs'], {
  cwd: new URL('../', import.meta.url),
  env: {
    PATH: process.env.PATH,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    BLOG_API_ORIGIN: `http://127.0.0.1:${api.address().port}`,
    BLOG_ORIGIN: origin,
    APP_ORIGIN: 'http://localhost:5173',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.pipe(process.stdout);
server.stderr.pipe(process.stderr);
console.log(`Sample-only blog preview: ${origin}`);
const close = () => {
  server.kill('SIGTERM');
  api.close();
};
process.on('SIGINT', close);
process.on('SIGTERM', close);
server.on('exit', () => {
  api.close();
});
