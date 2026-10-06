import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
test('blog is optional, credential-free and its host never forwards application writes', () => {
  const compose = read('compose.yaml');
  const blog = compose.split('\n  blog:')[1]?.split('\n  caddy:')[0];
  assert.ok(blog);
  assert.match(blog, /profiles: \["blog"\]/);
  assert.doesNotMatch(blog, /DATABASE_URL|JWT_SECRET|BETTER_AUTH_SECRET|S3_SECRET/);
  const caddy = read('ops/Caddyfile');
  assert.match(caddy, /@blog host/);
  assert.match(caddy, /@blogWrite not method GET HEAD/);
  assert.match(caddy, /respond @blogWrite 405/);
  assert.match(caddy, /reverse_proxy blog:4321/);
  assert.match(caddy, /respond "Not found" 404/);
});
test('existing images retain the new transitive package and immutable lockfile install', () => {
  for (const path of ['apps/api/Dockerfile', 'apps/web/Dockerfile', 'ops/backup.Dockerfile', 'apps/blog/Dockerfile']) {
    const text = read(path);
    assert.match(text, /COPY packages\/blog-content\/package.json/);
    assert.match(text, /COPY apps\/blog\/package.json/);
    assert.match(text, /install --frozen-lockfile/);
  }
});
