import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const read = file => readFileSync(file, 'utf8');

test('pnpm discovers the Java blog frontend in the product workspace', () => {
  const packages = JSON.parse(
    execFileSync('corepack', ['pnpm', 'list', '-r', '--depth', '-1', '--json'], { encoding: 'utf8' }),
  );
  assert.equal(packages.find(pkg => pkg.name === '@dontskb/blog')?.path, resolve('backend/blog/frontend'));
});

test('local development and acceptance default to the in-repository Java backend', () => {
  for (const file of ['scripts/dev-workspace.mjs', 'scripts/test-backend.mjs']) {
    assert.match(read(file), /resolve\(client, 'backend'\)/, file);
    assert.doesNotMatch(read(file), /DontsKb-server/, file);
    assert.match(read(file), /process\.env\.DONTS_BACKEND_ROOT/, file);
  }
});

test('Web image installs the relocated blog workspace manifest', () => {
  const dockerfile = read('apps/web/Dockerfile');
  assert.match(
    dockerfile.split('RUN corepack pnpm install')[0],
    /^COPY backend\/blog\/frontend\/package\.json backend\/blog\/frontend\/package\.json$/m,
  );
  assert.doesNotMatch(dockerfile, /apps\/blog/);
});

test('root Docker context excludes backend build outputs and private local state', () => {
  const ignored = read('.dockerignore').split(/\r?\n/);
  for (const pattern of ['**/.local', '**/target', '**/dist-assets', '**/agent-env', '**/agent-model.env']) {
    assert.ok(ignored.includes(pattern), pattern);
  }
});
