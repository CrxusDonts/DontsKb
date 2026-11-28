import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

async function verifyRemoteServing(baseURL) {
  for (const path of ['/', '/documents/probe']) {
    const response = await fetch(new URL(path, baseURL));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.match(response.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    const html = await response.text();
    const src = html.match(/<script[^>]*src="([^"]+)"/)?.[1];
    assert.ok(src, 'Entrypoint must load a bundled script');
    const asset = await fetch(new URL(src, baseURL));
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type') ?? '', /javascript/);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  }
  const missing = await fetch(new URL('/assets/missing.js', baseURL));
  assert.equal(missing.status, 404);
  assert.doesNotMatch(await missing.text(), /<!doctype html>/i);
  const host = await fetch(new URL('/html-runtime-host.html', baseURL));
  assert.equal(host.status, 200);
  assert.equal(host.headers.get('cache-control'), 'no-cache');
  assert.equal(host.headers.get('content-security-policy'), null, 'HTML host keeps its own isolated meta CSP');
}

execFileSync(process.execPath, ['apps/web/scripts/sync-blog-errors.mjs', '--check']);

test('Non-root production Caddy serves remote Web with a private checkout umask', {
  timeout: 120000,
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'dontskb-remote-serving-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'assets'));
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><script type="module" src="/assets/index-test123.js"></script>',
  );
  writeFileSync(join(root, 'assets/index-test123.js'), 'document.body.dataset.version="A";');
  writeFileSync(join(root, 'html-runtime-host.html'), readFileSync('apps/web/public/html-runtime-host.html'));
  mkdirSync(join(root, 'apps/web'), { recursive: true });
  const config = join(root, 'apps/web/Caddyfile');
  writeFileSync(config, readFileSync('apps/web/Caddyfile'), { mode: 0o600 });
  chmodSync(config, 0o600);
  // Exercise the actual runtime stage, including COPY permissions and USER caddy.
  const runtime = readFileSync('apps/web/Dockerfile', 'utf8').split('FROM caddy:')[1];
  if (!runtime) throw new Error('Missing production Caddy stage');
  writeFileSync(
    join(root, 'Dockerfile'),
    `FROM caddy:${runtime}`
      .replace('COPY --from=build /app/apps/web/dist /srv', 'COPY . /srv')
      .replace('COPY --from=build /app/blog-preview-dist /srv', ''),
  );
  const image = `dontskb-remote-serving-${root.split('/').at(-1).toLowerCase()}`;
  execFileSync('docker', ['build', '--tag', image, root], { stdio: 'pipe' });
  let id;
  t.after(() => {
    if (id) execFileSync('docker', ['rm', '--force', id], { stdio: 'ignore' });
    execFileSync('docker', ['image', 'rm', image], { stdio: 'ignore' });
  });
  const container = execFileSync(
    'docker',
    ['run', '-d', '-e', 'JAVA_API_UPSTREAM=127.0.0.1:9', '-p', '127.0.0.1:0:80', image],
    { encoding: 'utf8' },
  ).trim();
  if (!/^[a-f0-9]{64}$/.test(container)) throw new Error('Invalid dedicated container identity');
  id = container;
  const port = execFileSync('docker', ['port', id, '80/tcp'], { encoding: 'utf8' }).trim().split(':').at(-1);
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      await fetch(base);
      break;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  await verifyRemoteServing(base);
  assert.equal((await fetch(base + '/api/v1/unavailable')).status, 502);
  const unavailable = await fetch(base + '/blog/site');
  assert.equal(unavailable.status, 503);
  const unavailableBody = await unavailable.text();
  assert.match(unavailableBody, /博客暂时不可用/);
  assert.match(unavailableBody, /href="\/blog\/site"/);
  assert.equal((await fetch(base + '/blog-preview')).status, 503);
  const search = await fetch(base + '/blog/site/-/search/results.json?q=x');
  assert.equal(search.status, 503);
  assert.deepEqual(await search.json(), { message: '暂时无法搜索，请稍后重试。' });
  assert.equal(search.headers.get('x-content-type-options'), 'nosniff');
});

test('Caddy forwards Java reader routes without credentials', { timeout: 120000 }, async t => {
  const { createServer } = await import('node:http');
  const root = mkdtempSync(join(tmpdir(), 'dontskb-blog-serving-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'apps/web'), { recursive: true });
  writeFileSync(join(root, 'apps/web/Caddyfile'), readFileSync('apps/web/Caddyfile'));
  const runtime = readFileSync('apps/web/Dockerfile', 'utf8').split('FROM caddy:')[1];
  writeFileSync(
    join(root, 'Dockerfile'),
    `FROM caddy:${runtime}`.replace('COPY --from=build /app/apps/web/dist /srv', 'COPY . /srv'),
  );
  const seen = [];
  const backend = createServer((request, response) => {
    seen.push({ url: request.url, headers: request.headers });
    response
      .writeHead(request.url === '/blog/missing' ? 404 : 200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "frame-ancestors 'self'",
      })
      .end(`java:${request.url}`);
  });
  await new Promise(resolve => backend.listen(0, '0.0.0.0', resolve));
  t.after(() => new Promise(resolve => backend.close(resolve)));
  const image = `dontskb-blog-serving-${root.split('/').at(-1).toLowerCase()}`;
  execFileSync('docker', ['build', '--tag', image, root], { stdio: 'pipe' });
  let id;
  t.after(() => {
    if (id) execFileSync('docker', ['rm', '--force', id], { stdio: 'ignore' });
    execFileSync('docker', ['image', 'rm', image], { stdio: 'ignore' });
  });
  id = execFileSync(
    'docker',
    [
      'run',
      '-d',
      '-e',
      `JAVA_API_UPSTREAM=host.docker.internal:${backend.address().port}`,
      '-p',
      '127.0.0.1:0:80',
      image,
    ],
    { encoding: 'utf8' },
  ).trim();
  const port = execFileSync('docker', ['port', id, '80/tcp'], { encoding: 'utf8' }).trim().split(':').at(-1);
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      await fetch(base);
      break;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  for (const path of [
    '/blog/site/-/posts?page=2',
    '/blog-preview',
    '/blog-assets/a.js',
    '/robots.txt',
    '/blog/missing',
    '/blog/site/-/search/results.json?q=abc',
  ]) {
    const response = await fetch(base + path, {
      headers: { Authorization: 'Bearer secret', Cookie: 'session=secret' },
    });
    assert.equal(response.status, path === '/blog/missing' ? 404 : 200);
    assert.equal(await response.text(), `java:${path}`);
    assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'self'");
  }
  assert.equal((await fetch(base + '/blog/site/-/search/results.json', { method: 'POST' })).status, 405);
  for (const request of seen) {
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers.cookie, undefined);
  }
});
