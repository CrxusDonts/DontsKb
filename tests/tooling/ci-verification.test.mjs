import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const packagePaths = [
  'apps/api',
  'apps/browser-extension',
  'apps/cli',
  'apps/web',
  'packages/api-client',
  'packages/editor',
  'packages/sdk',
  'packages/shared',
];

test('CI selects changes since the successful ancestor, including intervening failed commits', async t => {
  const { planVerification, selectBaseline, commandsFor } = await import('../../scripts/ci-verify.mjs');
  const cwd = await mkdtemp(path.join(tmpdir(), 'dontskb-ci-verification-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const file of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json', 'tsconfig.base.json']) {
    await copyFile(path.join(root, file), path.join(cwd, file));
  }
  for (const pkg of packagePaths) {
    await mkdir(path.join(cwd, pkg), { recursive: true });
    await copyFile(path.join(root, pkg, 'package.json'), path.join(cwd, pkg, 'package.json'));
  }
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      // Keep commits in the same second so unrelated history cannot depend on timing.
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-10-07T00:00:00Z',
        GIT_COMMITTER_DATE: '2026-10-07T00:00:00Z',
      },
    }).trim();
  const commit = (message = 'fixture') => {
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      message,
    );
    return git('rev-parse', 'HEAD');
  };
  const change = async (file, body = '// changed\n') => {
    await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
    await writeFile(path.join(cwd, file), body);
    return commit();
  };
  git('init', '-q');
  const base = commit();
  const options = { cwd, base, turbo: path.join(root, 'node_modules/turbo/bin/turbo') };
  await change('docs/guide.md');
  assert.deepEqual(planVerification(options).packages, []);
  assert.equal(planVerification(options).deploy, false);
  const failed = await change('apps/web/src/change.ts');
  const head = await change('apps/cli/src/change.ts');
  const runs = [
    { id: 3, head_sha: head, conclusion: 'success', head_branch: 'main' },
    { id: 2, head_sha: failed, conclusion: 'failure', head_branch: 'main' },
    { id: 1, head_sha: base, conclusion: 'success', head_branch: 'main' },
  ];
  assert.equal(selectBaseline(runs, { cwd, head, currentRunId: '3' }), base);
  const plan = planVerification(options);
  assert.deepEqual(plan.packages, ['@dontskb/cli', '@dontskb/web']);
  assert.equal(plan.deploy, true);
  const build = commandsFor(plan, 'build');
  assert.ok(build.some(args => args.includes('build:bundle')));
  assert.ok(build.filter(args => args.includes('turbo')).every(args => !args.includes('--filter=@dontskb/web')));
  git('reset', '--hard', base);
  await change('apps/cli/src/only.ts');
  assert.equal(planVerification(options).deploy, false);
  git('reset', '--hard', base);
  await change('apps/web/src/only.ts');
  const web = planVerification(options);
  assert.deepEqual(web.packages, ['@dontskb/web']);
  assert.equal(web.backup, false);
  assert.deepEqual(commandsFor(web, 'build'), [['pnpm', '--filter', '@dontskb/web', 'build:bundle']]);
  git('reset', '--hard', base);
  await change('packages/sdk/src/only.ts');
  const sdk = planVerification(options);
  assert.ok(sdk.packages.includes('@dontskb/cli'));
  assert.ok(sdk.packages.includes('@dontskb/browser-extension'));
  assert.ok(commandsFor(sdk, 'artifact').some(args => args.includes('test:artifact')));
  git('reset', '--hard', base);
  await change('packages/editor/src/change.ts');
  assert.deepEqual(planVerification(options).packages, [
    '@dontskb/api',
    '@dontskb/cli',
    '@dontskb/editor',
    '@dontskb/web',
  ]);
  git('reset', '--hard', base);
  await change('ops/Caddyfile');
  const operations = planVerification(options);
  assert.deepEqual(operations.packages, []);
  assert.equal(operations.deploy, true);
  assert.equal(operations.backup, true);
  assert.equal(operations.tooling, true);
  git('reset', '--hard', base);
  await change('tests/tooling/cli-installer.test.mjs');
  assert.ok(commandsFor(planVerification(options), 'tooling').flat().includes('tests/tooling/cli-installer.test.mjs'));
  for (const file of ['pnpm-lock.yaml', 'turbo.json', 'scripts/unknown.mjs']) {
    git('reset', '--hard', base);
    await change(file, (await readFile(path.join(cwd, file), 'utf8').catch(() => '')) + '\n');
    assert.equal(planVerification(options).full, true, file);
  }
  git('reset', '--hard', base);
  const fallback = planVerification({ ...options, base: undefined });
  assert.equal(fallback.full, true);
  assert.equal(fallback.packages.length, packagePaths.length);
  assert.equal(fallback.backup, true);
  assert.equal(planVerification({ ...options, base: 'f'.repeat(40) }).full, true);
  assert.equal(planVerification({ ...options, full: true }).full, true);
  git('checkout', '--orphan', 'unrelated');
  const unrelated = commit('unrelated history');
  assert.notEqual(unrelated, base);
  git('checkout', '-q', base);
  assert.equal(planVerification({ ...options, base: unrelated }).full, true);
  assert.equal(
    selectBaseline([{ id: 4, head_sha: unrelated, conclusion: 'success', head_branch: 'main' }], { cwd, head: base }),
    undefined,
  );
});

test('a Web-only plan omits client tooling and unrelated artifact checks', async () => {
  const { commandsFor } = await import('../../scripts/ci-verify.mjs');
  const plan = { packages: ['@dontskb/web'], full: false, tooling: true };
  const tooling = commandsFor(plan, 'tooling').flat();
  assert.ok(!tooling.some(arg => /cli-(installer|release)|browser-extension-release/.test(arg)));
  assert.deepEqual(commandsFor(plan, 'artifact'), []);
  assert.deepEqual(commandsFor({ ...plan, packages: [] }, 'test'), []);
});
