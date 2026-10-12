import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const taskRoot = await mkdtemp(join(tmpdir(), 'dontskb-native-fixture-'));
const root = fileURLToPath(new URL('../tests/fixtures/remote-web/', import.meta.url));
const port = 5173;
let version = 'A';
let offline = false;
for (const value of ['A', 'B'])
  await build({
    configFile: false,
    root,
    define: { __FIXTURE_VERSION__: JSON.stringify(value) },
    resolve: {
      alias: {
        react: fileURLToPath(new URL('../../web/node_modules/react', import.meta.url)),
        'react-dom': fileURLToPath(new URL('../../web/node_modules/react-dom', import.meta.url)),
      },
    },
    build: { target: 'safari17.4', outDir: join(taskRoot, value), emptyOutDir: true },
  });
const receipts = [];
const handler = async (request, response) => {
  if (request.url === '/redirect') {
    response.writeHead(302, { Location: 'http://127.0.0.1:5174/untrusted.html' });
    response.end();
    return;
  }
  if (request.url === '/__receipt' && request.method === 'POST') {
    let event = '';
    for await (const chunk of request) {
      event += chunk;
      if (event.length > 200) break;
    }
    receipts.push(event.slice(0, 200));
    console.log(`RECEIPT ${event.slice(0, 200)}`);
    response.end('ok');
    return;
  }
  if (offline) {
    response.writeHead(503);
    response.end('fixture offline');
    return;
  }
  const path = new URL(request.url, 'http://fixture.test').pathname;
  if (path === '/html-runtime-host.html') {
    response.setHeader('Content-Type', 'text/html');
    response.setHeader('Cache-Control', 'no-cache');
    response.end(await readFile(new URL('../../web/public/html-runtime-host.html', import.meta.url)));
    return;
  }
  if (path === '/external' || path === '/documents/native-target') console.log(`REQUEST ${path}`);
  const filename = path.startsWith('/assets/') ? path.slice(1) : 'index.html';
  if (filename.includes('..')) {
    response.writeHead(404);
    response.end();
    return;
  }
  try {
    const content = await readFile(resolve(taskRoot, version, filename));
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', filename === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable');
    response.setHeader(
      'Content-Type',
      filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : 'text/html',
    );
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' http://127.0.0.1:5173 http://127.0.0.1:5174; style-src 'self' 'unsafe-inline'; connect-src 'self' ipc: http://ipc.localhost; frame-src 'self' http://127.0.0.1:5174",
    );
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end();
  }
};
const servers = [
  createServer((req, res) => void handler(req, res)),
  createServer((req, res) => void handler(req, res)),
];
for (const [index, server] of servers.entries())
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(index === 0 ? port : 5174, '127.0.0.1', resolve);
  });
console.log(`Native fixture ready on 127.0.0.1:${port}; stdin A/B/offline/online.`);
createInterface({ input: process.stdin }).on('line', line => {
  if (['A', 'B'].includes(line)) version = line;
  if (line === 'offline') offline = true;
  if (line === 'online') offline = false;
  console.log(`STATE ${version} ${offline ? 'offline' : 'online'}`);
});
async function stop() {
  for (const server of servers) server.close();
  await rm(taskRoot, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
