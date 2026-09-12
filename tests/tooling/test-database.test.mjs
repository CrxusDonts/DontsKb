import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const wrapperPath = path.join(repositoryRoot, 'scripts', 'test-database.mjs');
const temporaryDirectories = new Set();

async function fakeCorepackEnvironment({ exitCode = 0 } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-test-database-'));
  temporaryDirectories.add(directory);
  const invocationPath = path.join(directory, 'invocation.json');
  const corepackPath = path.join(directory, 'corepack');
  await writeFile(
    corepackPath,
    `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.INVOCATION_PATH, JSON.stringify({
  argv: process.argv.slice(2),
  databaseUrl: process.env.DATABASE_URL,
  testDatabaseUrl: process.env.TEST_DATABASE_URL,
}));
process.exit(Number(process.env.FAKE_EXIT_CODE));
`,
  );
  await chmod(corepackPath, 0o755);
  return {
    environment: {
      ...process.env,
      PATH: `${directory}:${process.env.PATH ?? ''}`,
      INVOCATION_PATH: invocationPath,
      FAKE_EXIT_CODE: String(exitCode),
    },
    invocationPath,
  };
}

test.afterEach(async () => {
  await Promise.all([...temporaryDirectories].map(directory => rm(directory, { recursive: true, force: true })));
  temporaryDirectories.clear();
});

test('rejects a generic DATABASE_URL when TEST_DATABASE_URL is missing', async () => {
  const { environment } = await fakeCorepackEnvironment();
  delete environment.TEST_DATABASE_URL;
  environment.DATABASE_URL = 'postgresql://production.example/dontskb';

  await assert.rejects(
    execFileAsync(process.execPath, [wrapperPath, 'integration'], { cwd: repositoryRoot, env: environment }),
    error => {
      assert.match(error.stderr, /TEST_DATABASE_URL is required/);
      assert.doesNotMatch(error.stderr, /production\.example/);
      return true;
    },
  );
});

test('passes the explicit test database to each API suite command and preserves extra arguments', async () => {
  for (const [suite, packageScript, extraArguments] of [
    ['integration', 'test:integration', ['--reporter=dot']],
    ['auth', 'test:auth', ['--reporter=verbose']],
  ]) {
    const { environment, invocationPath } = await fakeCorepackEnvironment();
    environment.TEST_DATABASE_URL = `postgresql://test-user:test-password@test-db.example/dontskb_${suite}`;
    environment.DATABASE_URL = 'postgresql://production.example/dontskb';

    await execFileAsync(process.execPath, [wrapperPath, suite, ...extraArguments], {
      cwd: repositoryRoot,
      env: environment,
    });

    const invocation = JSON.parse(await readFile(invocationPath, 'utf8'));
    assert.deepEqual(invocation.argv, ['pnpm', '--filter', '@dontskb/api', packageScript, ...extraArguments]);
    assert.equal(invocation.databaseUrl, environment.TEST_DATABASE_URL);
  }
});

test('preserves the package command exit code', async () => {
  const { environment } = await fakeCorepackEnvironment({ exitCode: 23 });
  environment.TEST_DATABASE_URL = 'postgresql://test-user:test-password@test-db.example/dontskb_test';

  await assert.rejects(
    execFileAsync(process.execPath, [wrapperPath, 'integration'], { cwd: repositoryRoot, env: environment }),
    error => {
      assert.equal(error.code, 23);
      return true;
    },
  );
});

test('rejects unknown database suites without invoking the package manager', async () => {
  const { environment, invocationPath } = await fakeCorepackEnvironment();
  environment.TEST_DATABASE_URL = 'postgresql://test-user:test-password@test-db.example/dontskb_test';

  await assert.rejects(
    execFileAsync(process.execPath, [wrapperPath, 'everything'], { cwd: repositoryRoot, env: environment }),
    error => {
      assert.match(error.stderr, /Unknown database test suite: everything/);
      return true;
    },
  );
  await assert.rejects(readFile(invocationPath), { code: 'ENOENT' });
});
