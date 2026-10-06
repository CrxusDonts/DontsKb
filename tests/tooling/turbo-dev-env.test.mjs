import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const expectedEnvironment = {
  BLOG_ORIGIN: 'http://127.0.0.1:44321',
  BLOG_HOST: '127.0.0.1',
  BLOG_API_ORIGIN: 'http://127.0.0.1:43000',
  APP_ORIGIN: 'http://127.0.0.1:45173',
  BETTER_AUTH_SECRET: 'turbo-dev-env-contract-secret',
  JWT_SECRET: 'turbo-dev-jwt-env-contract-at-least-32-bytes',
  DATABASE_URL: 'postgres://contract:contract@127.0.0.1:45432/contract',
  ASSET_STORAGE_PATH: '/tmp/dontskb-turbo-env-fixture/assets',
};

// The dev contract belongs to the root turbo.json, so run the graph where it lives.
test('passes the README backend environment through the strict root dev task', () => {
  const report = JSON.parse(
    execFileSync(process.execPath, [`${root}/node_modules/turbo/bin/turbo`, 'run', 'dev', '--dry=json'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...expectedEnvironment },
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );

  assert.equal(report.envMode, 'strict');
  for (const task of report.tasks) {
    assert.deepEqual(
      task.environmentVariables.specified.passThroughEnv?.slice().sort(),
      Object.keys(expectedEnvironment).sort(),
    );
    const passthrough = task.environmentVariables.passthrough ?? [];
    assert.deepEqual(
      passthrough.map(entry => entry.slice(0, entry.indexOf('='))).sort(),
      Object.keys(expectedEnvironment).sort(),
    );
    for (const key of Object.keys(expectedEnvironment)) {
      assert.ok(
        passthrough.some(entry => new RegExp(`^${key}=[a-f0-9]{64}$`).test(entry)),
        `expected a hashed passthrough entry for ${key}`,
      );
    }
  }
});
