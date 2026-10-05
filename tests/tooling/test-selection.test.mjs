import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const packages = [
  'apps/api',
  'apps/browser-extension',
  'apps/cli',
  'apps/web',
  'packages/api-client',
  'packages/editor',
  'packages/sdk',
  'packages/shared',
];

test('browser extension tasks build the browser SDK entrypoint first', () => {
  for (const taskName of ['test', 'check', 'build']) {
    const report = JSON.parse(
      execFileSync(
        process.execPath,
        [
          path.join(root, 'node_modules/turbo/bin/turbo'),
          'run',
          taskName,
          '--filter=@dontskb/browser-extension',
          '--dry=json',
        ],
        {
          cwd: root,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      ),
    );
    const taskId = `@dontskb/browser-extension#${taskName}`;
    const extensionTask = report.tasks.find(task => task.taskId === taskId);
    assert.ok(extensionTask, `expected ${taskId} in the Turbo graph`);
    if (taskName !== 'build') assert.equal(extensionTask.resolvedTaskDefinition.cache, false);
    assert.ok(extensionTask.dependencies.includes('@dontskb/sdk#build'), `${taskId} must build the browser SDK`);
  }
});

// Exercise the installed Turbo graph and Git change detection, not a second hand-maintained graph.
test('changed tests select consumers, exclude unrelated dependencies, and broaden for root configuration', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-test-selection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const file of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json', 'tsconfig.base.json']) {
    await copyFile(path.join(root, file), path.join(directory, file));
  }
  for (const pkg of packages) {
    await mkdir(path.join(directory, pkg), { recursive: true });
    await copyFile(path.join(root, pkg, 'package.json'), path.join(directory, pkg, 'package.json'));
  }
  const git = (...args) => execFileSync('git', args, { cwd: directory, stdio: 'pipe' });
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Test fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'baseline',
  );
  const [executable, ...arguments_] = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
    .scripts['test:changed'].replace(/^PATH="\$PWD\/scripts\/bin:\$PATH" /, '')
    .split(/\s+/);
  assert.equal(executable, 'turbo');
  let lastDryRun;
  const selected = () => {
    const report = JSON.parse(
      execFileSync(process.execPath, [path.join(root, 'node_modules/turbo/bin/turbo'), ...arguments_, '--dry=json'], {
        cwd: directory,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
    lastDryRun = report;
    return report.tasks.map(task => task.taskId).sort();
  };
  const selectedTests = () => selected().filter(taskId => taskId.endsWith('#test'));
  assert.deepEqual(selected(), []);
  const change = async (file, body = '// fixture change\n') => {
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await writeFile(path.join(directory, file), body);
  };
  await change('docs/guide.md', '# Documentation only\n');
  assert.deepEqual(selected(), []);
  await change('apps/web/src/change.ts');
  assert.deepEqual(selected(), ['@dontskb/web#test']);
  git('add', '.');
  // Staged and untracked edits must have identical selection.
  assert.deepEqual(selected(), ['@dontskb/web#test']);
  await change('packages/editor/src/change.ts');
  assert.deepEqual(selected(), [
    '@dontskb/api#test',
    '@dontskb/api-client#build',
    '@dontskb/cli#test',
    '@dontskb/editor#test',
    '@dontskb/sdk#build',
    '@dontskb/web#test',
  ]);
  await change('apps/cli/src/change.ts');
  assert.deepEqual(selectedTests(), [
    '@dontskb/api#test',
    '@dontskb/cli#test',
    '@dontskb/editor#test',
    '@dontskb/web#test',
  ]);
  await change('packages/sdk/src/change.ts');
  assert.deepEqual(selectedTests(), [
    '@dontskb/api#test',
    '@dontskb/browser-extension#test',
    '@dontskb/cli#test',
    '@dontskb/editor#test',
    '@dontskb/sdk#test',
    '@dontskb/web#test',
  ]);
  await change('turbo.json', (await readFile(path.join(root, 'turbo.json'), 'utf8')) + '\n');
  assert.deepEqual(
    selectedTests(),
    [
      '@dontskb/api#test',
      '@dontskb/api-client#test',
      '@dontskb/browser-extension#test',
      '@dontskb/cli#test',
      '@dontskb/editor#test',
      '@dontskb/sdk#test',
      '@dontskb/shared#test',
      '@dontskb/web#test',
    ].sort(),
  );
  // From the same dry-run graph: the CLI test task must build the SDK runtime it executes.
  const cliTestTask = lastDryRun.tasks.find(task => task.taskId === '@dontskb/cli#test');
  assert.ok(cliTestTask, 'expected the CLI test task in the Turbo graph');
  assert.ok(cliTestTask.dependencies.includes('@dontskb/sdk#build'));
});
