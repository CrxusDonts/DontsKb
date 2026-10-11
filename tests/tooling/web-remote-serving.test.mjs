import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { verifyRemoteServing } from '../../apps/desktop/scripts/remote-serving-smoke.mjs';
test('Caddy serves revalidated entrypoints, immutable real assets, isolated HTML host and true chunk misses', {
  timeout: 60000,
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
  const id = execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '-d',
      '-p',
      '127.0.0.1:0:80',
      '--mount',
      `type=bind,source=${root},target=/srv,readonly`,
      '--mount',
      `type=bind,source=${resolve('apps/web/Caddyfile')},target=/etc/caddy/Caddyfile,readonly`,
      'caddy:2.10.2-alpine',
    ],
    { encoding: 'utf8' },
  ).trim();
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid dedicated container identity');
  t.after(() => execFileSync('docker', ['stop', id], { stdio: 'ignore' }));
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
});
