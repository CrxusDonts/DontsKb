import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('reader uses a Java upstream and receives no application credentials', () => {
  const compose = readFileSync('compose.yaml', 'utf8');
  assert.ok(compose.includes('BLOG_API_ORIGIN: http://${JAVA_API_UPSTREAM'));
  assert.doesNotMatch(compose, /JWT_SECRET|BETTER_AUTH_SECRET|DATABASE_URL/);
  const caddy = readFileSync('apps/web/Caddyfile', 'utf8');
  assert.match(caddy, /header_up -Authorization/);
  assert.match(caddy, /header_up -Cookie/);
  assert.match(caddy, /flush_interval -1/);
});

test('Compose preserves the configured public and trusted preview origins', () => {
  const input = {
    ...process.env,
    JAVA_API_UPSTREAM: 'java.invalid:8080',
    APP_ORIGIN: 'https://app.example.test',
    BLOG_ORIGIN: 'https://blog.example.test',
    APP_ORIGINS: 'https://app.example.test,tauri://localhost',
  };
  const config = JSON.parse(
    execFileSync('docker', ['compose', '--env-file', '/dev/null', 'config', '--format', 'json'], {
      encoding: 'utf8',
      env: input,
    }),
  );
  assert.equal(config.services.blog.environment.APP_ORIGIN, input.APP_ORIGIN);
  assert.equal(config.services.blog.environment.BLOG_ORIGIN, input.BLOG_ORIGIN);
  assert.equal(config.services.blog.environment.APP_ORIGINS, input.APP_ORIGINS);
});
test('Compose defaults blog and preview origins to the explicit Web origin', () => {
  const input = { ...process.env, JAVA_API_UPSTREAM: 'java.invalid:8080', APP_ORIGIN: 'https://app.example.test' };
  delete input.BLOG_ORIGIN;
  delete input.APP_ORIGINS;
  const config = JSON.parse(
    execFileSync('docker', ['compose', '--env-file', '/dev/null', 'config', '--format', 'json'], {
      encoding: 'utf8',
      env: input,
    }),
  );
  assert.equal(config.services.blog.environment.BLOG_ORIGIN, input.APP_ORIGIN);
  assert.equal(config.services.blog.environment.APP_ORIGINS, input.APP_ORIGIN);
});
