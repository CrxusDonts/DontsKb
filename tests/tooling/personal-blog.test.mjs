import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('public blog proxies Java and never forwards credentials', () => {
  const caddy = readFileSync('apps/web/Caddyfile', 'utf8');
  assert.match(caddy, /reverse_proxy \{\$JAVA_API_UPSTREAM\}/);
  assert.match(caddy, /header_up -Authorization/);
  assert.match(caddy, /header_up -Cookie/);
  assert.match(caddy, /Cache-Control "no-store"/);
  assert.doesNotMatch(caddy, /BLOG_STATIC_ROOT/);
});

test('Compose runs Web without a static blog volume', () => {
  const config = JSON.parse(
    execFileSync('docker', ['compose', '--env-file', '/dev/null', 'config', '--format', 'json'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        JAVA_API_UPSTREAM: 'java.invalid:8080',
        BLOG_STATIC_ROOT: '/tmp/blog-static',
        BLOG_PREVIEW_APP_ORIGINS: 'https://app.example.test',
      },
    }),
  );
  assert.deepEqual(Object.keys(config.services), ['web']);
  assert.equal(config.services.web.environment.JAVA_API_UPSTREAM, 'java.invalid:8080');
  assert.equal(config.services.web.volumes, undefined);
});
