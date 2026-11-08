import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => readFileSync(file, 'utf8');
const tracked = () =>
  execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(file => file && existsSync(file));

test('the client workspace has no runnable Node backend or retired protocol', () => {
  for (const file of [
    'apps/api/package.json',
    'packages/api-client/openapi.json',
    'packages/api-client/src/schema.d.ts',
    'apps/web/src/features/agent/agent-provider.tsx',
  ])
    assert.equal(existsSync(file), false, file);
  const violations = tracked()
    .filter(file => /^(?:apps|packages)\/.*\.(?:ts|tsx|mjs|json)$/.test(file) && !file.includes('/tests/'))
    .filter(file =>
      /@nestjs\/|@earendil-works\/|from ['"]\.\/schema\.js['"]|features\/agent\/agent-provider/.test(read(file)),
    );
  assert.deepEqual(violations, []);
});
test('workspace verification and client images are independent of the deleted server', () => {
  for (const file of ['package.json', 'apps/web/Dockerfile', 'apps/blog/Dockerfile'])
    assert.doesNotMatch(read(file), /@dontskb\/api\b(?!-client)|apps\/api/);
  assert.match(read('apps/web/Caddyfile'), /JAVA_API_UPSTREAM/);
  assert.doesNotMatch(read('apps/web/Caddyfile'), /api:3000/);
});
test('retired production and destructive maintenance entry points cannot still run', () => {
  for (const file of [
    'scripts/deploy-production.sh',
    'scripts/backup.mjs',
    'scripts/restore.mjs',
    'ops/backup.Dockerfile',
    'compose.external-db.yaml',
  ])
    assert.equal(existsSync(file), false, file);
  for (const name of readdirSync('.github/workflows'))
    assert.doesNotMatch(
      read('.github/workflows/' + name),
      /deploy-production\.sh|DEPLOY_SSH|@dontskb\/api\b(?!-client)/,
      name,
    );
});
