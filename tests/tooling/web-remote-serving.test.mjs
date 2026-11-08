import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifyRemoteServing } from '../../apps/desktop/scripts/remote-serving-smoke.mjs';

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
    `FROM caddy:${runtime}`.replace('COPY --from=build /app/apps/web/dist /srv', 'COPY . /srv'),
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
    [
      'run',
      '-d',
      '-e',
      'JAVA_API_UPSTREAM=127.0.0.1:9',
      '-e',
      'BLOG_UPSTREAM=127.0.0.1:9',
      '-p',
      '127.0.0.1:0:80',
      image,
    ],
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
  for (const endpoint of ['/api/v1/unavailable', '/blog-preview']) {
    const response = await fetch(base + endpoint);
    assert.equal(response.status, 502, `${endpoint} must reach its configured upstream rather than the SPA`);
  }
});
