import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const script = new URL('../../scripts/deploy-production.sh', import.meta.url).pathname;
const workflow = new URL('../../.github/workflows/deploy-production.yml', import.meta.url).pathname;
const packageManifest = new URL('../../package.json', import.meta.url).pathname;
const revision = 'a'.repeat(40);

test('production verification gates formatting, lint and deprecations before tests', async () => {
  const source = await readFile(workflow, 'utf8');
  const lint = source.indexOf('run: corepack pnpm lint');
  const format = source.indexOf('run: corepack pnpm format:check');
  const deprecations = source.indexOf('run: corepack pnpm check:deprecations');
  const tests = source.indexOf('corepack pnpm exec turbo run test');
  assert.ok(lint >= 0 && format > lint && deprecations > format && tests > deprecations);
});

test('root verification and browser commands stay on the pinned package manager', async () => {
  const manifest = JSON.parse(await readFile(packageManifest, 'utf8'));
  assert.match(manifest.scripts.verify, /^corepack pnpm lint && corepack pnpm format:check &&/);
  assert.match(manifest.scripts['test:e2e:chromium'], /corepack pnpm --filter/);
  assert.match(manifest.scripts['test:e2e:webkit'], /corepack pnpm --filter/);
});

async function runDeploy(t, failure = '', sha = revision, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-deploy-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const log = join(root, 'commands.log');
  await mkdir(bin);
  await mkdir(join(root, 'app'));
  await writeFile(join(root, '.env.prod'), '# private configuration\n');
  const executable = async (path, content) => writeFile(path, `#!/bin/bash\nset -eu\n${content}\n`, { mode: 0o755 });
  await executable(
    join(bin, 'git'),
    `
case "$*" in
  *"diff --quiet"*"apps/api/src/db"*) exit "$MIGRATION_CHANGE" ;;
  *"rev-parse HEAD"*) printf '%s\\n' '${'b'.repeat(40)}' ;;
esac
`,
  );
  await executable(join(bin, 'flock'), 'exit 0');
  await executable(join(bin, 'curl'), 'printf "http-check\\n" >> "$COMMAND_LOG"; [ "$FAIL_STAGE" != health ]');
  await executable(
    join(bin, 'docker'),
    'printf "docker %s\\n" "$*" >> "$COMMAND_LOG"; if [[ "$*" == *prune* ]]; then [ "$FAIL_STAGE" != cleanup ]; fi',
  );
  await executable(
    join(root, 'compose'),
    `
[[ $APP_RELEASE == '${revision}' ]] || { echo 'Deployment release mismatch.' >&2; exit 1; }
printf 'compose %s\\n' "$*" >> "$COMMAND_LOG"
if [[ " $* " == *" run "* && " $* " == *" --no-build "* ]]; then
  echo 'Compose run does not support --no-build.' >&2
  exit 2
fi
case "$*" in
  "ps -q api") if [ "$FAIL_STAGE" != stopped-api ]; then printf 'previous-api-container\\n'; fi ;;
  "build migrate api web caddy") [ "$FAIL_STAGE" != build ] ;;
  "run --rm --no-deps migrate corepack pnpm --filter @dontskb/api exec drizzle-kit --version") [ "$FAIL_STAGE" != migration-tools ] ;;
  *"scripts/preflight-database.ts"*) [ "$FAIL_STAGE" != database-preflight ] ;;
  *"scripts/backup.mjs"*) [ "$FAIL_STAGE" != backup ] ;;
  "run --rm --no-deps migrate") [ "$FAIL_STAGE" != migration ] ;;
  "up -d --no-build --wait --wait-timeout 180") [ "$FAIL_STAGE" != startup ] ;;
esac
`,
  );
  const result = spawnSync('bash', [script, sha], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      DEPLOY_ROOT: root,
      COMMAND_LOG: log,
      FAIL_STAGE: failure,
      MIGRATION_CHANGE: '1',
      ...options,
    },
  });
  const commands = await readFile(log, 'utf8').catch(() => '');
  return { ...result, root, commands };
}

test('production deployment backs up stopped writers before migrating and records the verified revision', async t => {
  const result = await runDeploy(t);
  assert.equal(result.status, 0, result.stderr);
  const steps = result.commands;
  assert.ok(steps.indexOf('build migrate api web caddy') < steps.indexOf('stop api'));
  assert.ok(steps.indexOf('drizzle-kit --version') > steps.indexOf('build migrate api web caddy'));
  assert.ok(steps.indexOf('drizzle-kit --version') < steps.indexOf('stop api'));
  assert.ok(steps.indexOf('scripts/preflight-database.ts') > steps.indexOf('drizzle-kit --version'));
  assert.ok(steps.indexOf('scripts/preflight-database.ts') < steps.indexOf('stop api'));
  assert.ok(steps.indexOf('stop api') < steps.indexOf('scripts/backup.mjs'));
  assert.ok(steps.indexOf('scripts/backup.mjs') < steps.indexOf('compose run --rm --no-deps migrate\n'));
  assert.ok(steps.indexOf('compose run --rm --no-deps migrate\n') < steps.indexOf('up -d --no-build'));
  assert.ok(steps.indexOf('compose rm --force migrate') > steps.lastIndexOf('http-check'));
  assert.equal(await readFile(join(result.root, 'deployed-commit'), 'utf8'), `${revision}\n`);
});

for (const stage of ['migration', 'startup', 'health']) {
  test(`a ${stage} failure preserves the Compose migration container for inspection`, async t => {
    const result = await runDeploy(t, stage);
    assert.notEqual(result.status, 0);
    assert.ok(!result.commands.includes('compose rm'));
    await assert.rejects(readFile(join(result.root, 'deployed-commit')), { code: 'ENOENT' });
  });
}

test('a failed image build leaves the existing API running', async t => {
  const result = await runDeploy(t, 'build');
  assert.notEqual(result.status, 0);
  assert.ok(!result.commands.includes('stop api'));
  assert.ok(!result.commands.includes('compose run --rm --no-deps migrate\n'));
});

test('unusable migration tools leave the existing API running and prevent backup or migration', async t => {
  const result = await runDeploy(t, 'migration-tools');
  assert.notEqual(result.status, 0);
  assert.ok(!result.commands.includes('stop api'));
  assert.ok(!result.commands.includes('scripts/backup.mjs'));
  assert.ok(!result.commands.includes('compose run --rm --no-deps migrate\n'));
});

test('a failed backup restarts the previous API container and prevents migration', async t => {
  const result = await runDeploy(t, 'backup');
  assert.notEqual(result.status, 0);
  assert.ok(result.commands.includes('docker start previous-api-container'));
  assert.ok(!result.commands.includes('compose run --rm --no-deps migrate\n'));
});

test('an inaccessible or unprepared database leaves the previous API running', async t => {
  const result = await runDeploy(t, 'database-preflight');
  assert.notEqual(result.status, 0);
  assert.ok(!result.commands.includes('stop api'));
  assert.ok(!result.commands.includes('scripts/backup.mjs'));
  assert.ok(!result.commands.includes('compose run --rm --no-deps migrate\n'));
});

test('a migration failure does not restart an old API against a potentially changed database', async t => {
  const result = await runDeploy(t, 'migration');
  assert.notEqual(result.status, 0);
  assert.ok(result.commands.includes('compose run --rm --no-deps migrate\n'));
  assert.ok(!result.commands.includes('docker start'));
  assert.ok(!result.commands.includes('up -d'));
});

test('invalid revisions are rejected before contacting Docker', async t => {
  const result = await runDeploy(t, '', 'main; unexpected-command');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /40-character commit SHA/);
  assert.equal(result.commands, '');
});

test('an already stopped production API requires inspection instead of skipping the backup', async t => {
  const result = await runDeploy(t, 'stopped-api');
  assert.notEqual(result.status, 0);
  assert.ok(!result.commands.includes('compose run --rm --no-deps migrate\n'));
  assert.ok(!result.commands.includes('build migrate'));
});

test('ordinary deployment skips backup and retention', async t => {
  const result = await runDeploy(t, '', revision, { MIGRATION_CHANGE: '0', DEPLOY_BACKUP: 'auto' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.commands.includes('scripts/backup.mjs'));
  assert.ok(!result.commands.includes('scripts/prune-backups.mjs'));
});
test('explicit backup covers planned bulk data operations even without migration changes', async t => {
  const result = await runDeploy(t, '', revision, { MIGRATION_CHANGE: '0', DEPLOY_BACKUP: 'always' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.commands.includes('scripts/backup.mjs'));
  assert.ok(result.commands.indexOf('scripts/prune-backups.mjs') > result.commands.lastIndexOf('http-check'));
});
test('failed revision comparison cannot silently skip backup', async t => {
  const result = await runDeploy(t, '', revision, { MIGRATION_CHANGE: '128', DEPLOY_BACKUP: 'auto' });
  assert.notEqual(result.status, 0);
  assert.ok(!result.commands.includes('stop api'));
});

test('successful deployment prunes only dangling images and bounds unused build cache', async t => {
  const result = await runDeploy(t);
  assert.equal(result.status, 0, result.stderr);
  const cleanup = result.commands.split('\n').filter(line => line.startsWith('docker '));
  assert.deepEqual(cleanup, ['docker image prune --force', 'docker builder prune --keep-storage 4GB --force']);
  assert.ok(result.commands.indexOf('docker image prune') > result.commands.lastIndexOf('http-check'));
});

for (const stage of ['build', 'migration', 'startup', 'health']) {
  test(`${stage} failure skips Docker cleanup`, async t => {
    const result = await runDeploy(t, stage);
    assert.notEqual(result.status, 0);
    assert.ok(!result.commands.includes('prune --'));
  });
}

test('cleanup failure warns but preserves the successful deployment record and attempts both cleanups', async t => {
  const result = await runDeploy(t, 'cleanup');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(join(result.root, 'deployed-commit'), 'utf8'), `${revision}\n`);
  assert.match(result.stderr, /WARNING: Docker image cleanup failed/);
  assert.match(result.stderr, /WARNING: Docker build cache cleanup failed/);
  assert.ok(result.commands.includes('docker builder prune --keep-storage 4GB --force'));
});
