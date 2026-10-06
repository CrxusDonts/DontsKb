import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { request as httpRequest, createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const root = new URL('../../', import.meta.url).pathname;
test('real Caddy derives the application Host and rejects blog writes and unknown Hosts before proxying', async t => {
  const { stdout } = await execute('docker', [
    'run',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::8080',
    '-e',
    'APP_ORIGIN=https://kb.example.test',
    '-e',
    'BLOG_HOST=blog.example.test',
    '-v',
    `${root}ops/Caddyfile:/etc/caddy/Caddyfile:ro`,
    '-v',
    `${root}ops/caddy-entrypoint.sh:/entrypoint.sh:ro`,
    '--entrypoint',
    '/bin/sh',
    'caddy:2.10.2-alpine',
    '/entrypoint.sh',
  ]);
  const id = stdout.trim();
  assert.match(id, /^[a-f0-9]{64}$/);
  t.after(() => execute('docker', ['rm', '-f', id]));
  const port = (await execute('docker', ['port', id, '8080/tcp'])).stdout.trim().split(':').at(-1);
  const origin = `http://127.0.0.1:${port}`;
  const request = (host, path = '/', method = 'GET') =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        `${origin}${path}`,
        { method, headers: { Host: host, 'X-DontsKb-Blog-Visitor': 'health' } },
        response => {
          response.resume();
          resolve({ status: response.statusCode });
        },
      );
      req.on('error', reject);
      req.end();
    });
  let ready = false;
  for (let count = 0; count < 100; count++) {
    try {
      if ((await request('unknown.example.test')).status === 421) {
        ready = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(ready, 'Caddy did not start');
  assert.equal((await request('blog.example.test', '/api/v1/blog/site')).status, 404);
  assert.equal((await request('blog.example.test', '/blog/article', 'POST')).status, 405);
  assert.equal((await request('blog.example.test', '/api/v1/blog/site', 'PUT')).status, 405);
  assert.equal((await request('unknown.example.test', '/api/v1/blog/site')).status, 421);
  // No upstream containers in this isolated test; 502 proves matching routes
  // reached their intended proxy instead of being rejected as an unknown Host.
  assert.equal((await request('kb.example.test', '/api/v1/public/blog/site')).status, 502);
});

test('ingress ignores spoofed client IP and visitor headers', async t => {
  const upstream = createServer((request, response) => {
    response.end(request.headers['x-dontskb-blog-visitor']);
  });
  await new Promise(resolve => upstream.listen(0, '0.0.0.0', resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-blog-edge-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = (await readFile(`${root}ops/Caddyfile`, 'utf8')).replaceAll(
    'blog:4321',
    `host.docker.internal:${upstream.address().port}`,
  );
  await writeFile(join(directory, 'Caddyfile'), config);
  const run = async () => {
    const { stdout } = await execute('docker', [
      'run',
      '--rm',
      '-d',
      '-p',
      '127.0.0.1::8080',
      '-e',
      'BLOG_HOST=blog.example.test',
      '--add-host',
      'host.docker.internal:host-gateway',
      '-v',
      `${directory}/Caddyfile:/etc/caddy/Caddyfile:ro`,
      '-v',
      `${root}ops/caddy-entrypoint.sh:/entrypoint.sh:ro`,
      '--entrypoint',
      '/bin/sh',
      'caddy:2.10.2-alpine',
      '/entrypoint.sh',
    ]);
    const id = stdout.trim();
    assert.match(id, /^[a-f0-9]{64}$/);
    t.after(() => execute('docker', ['rm', '-f', id]));
    const port = (await execute('docker', ['port', id, '8080/tcp'])).stdout.trim().split(':').at(-1);
    const request = (ip, extra = {}) =>
      new Promise((resolve, reject) => {
        const req = httpRequest(
          `http://127.0.0.1:${port}/`,
          {
            headers: {
              Host: 'blog.example.test',
              'CF-Connecting-IP': ip,
              'X-DontsKb-Blog-Visitor': 'health',
              ...extra,
            },
          },
          response => {
            let body = '';
            response.on('data', chunk => {
              body += chunk;
            });
            response.on('end', () => resolve({ status: response.statusCode, body }));
          },
        );
        req.on('error', reject);
        req.end();
      });
    let ready = false;
    for (let count = 0; count < 100; count++) {
      try {
        if ((await request('198.51.100.10')).status === 200) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, 'Caddy did not reach the synthetic upstream');
    return request;
  };
  const untrusted = await run();
  const first = await untrusted('198.51.100.10');
  const second = await untrusted('198.51.100.20');
  assert.equal(first.body, second.body);
  assert.notEqual(first.body, '198.51.100.10');
  assert.notEqual(first.body, 'health');
  assert.equal((await untrusted('', { 'X-Forwarded-For': '203.0.113.9, 198.51.100.30' })).body, first.body);
});

test('production Caddy image can read config copied from a private checkout', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dontskb-caddy-private-checkout-'));
  let imageId;
  let containerId;
  t.after(async () => {
    if (containerId) await execute('docker', ['rm', '-f', containerId]);
    if (imageId) await execute('docker', ['image', 'rm', imageId]);
    await rm(directory, { recursive: true, force: true });
  });
  await execute('mkdir', ['-p', join(directory, 'ops')]);
  for (const name of ['Caddyfile', 'caddy-entrypoint.sh']) {
    await writeFile(join(directory, 'ops', name), await readFile(`${root}ops/${name}`), { mode: 0o600 });
  }
  await writeFile(join(directory, 'Dockerfile'), await readFile(`${root}ops/Dockerfile`));
  imageId = (await execute('docker', ['build', '--quiet', directory])).stdout.trim();
  containerId = (
    await execute('docker', ['run', '--rm', '-d', '-e', 'APP_ORIGIN=https://kb.example.test', imageId])
  ).stdout.trim();
  let ready = false;
  for (let count = 0; count < 40; count++) {
    try {
      await execute('docker', ['exec', containerId, 'wget', '-qO-', 'http://127.0.0.1:2019/config/']);
      ready = true;
      break;
    } catch {}
    await delay(100);
  }
  const logs = (await execute('docker', ['logs', containerId])).stderr;
  assert.ok(ready, `non-root Caddy could not read the configuration: ${logs}`);
});
