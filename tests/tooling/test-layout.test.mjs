import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('source lint ignores generated local acceptance caches', async () => {
  const local = path.join(root, '.local');
  await mkdir(local, { recursive: true });
  const directory = await mkdtemp(path.join(local, 'lint-scope-test-'));
  try {
    const file = path.join(directory, 'cached-dependency.js');
    await writeFile(file, 'const cachedDependency = 1;\n');
    const result = spawnSync(path.join(root, 'node_modules/.bin/biome'), ['lint', '--no-errors-on-unmatched', file], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, 'Generated acceptance caches must not participate in source lint.');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('production source trees contain no test suites, test helpers or fixtures', async () => {
  const misplaced = [];
  for (const group of ['apps', 'packages']) {
    for (const entry of await readdir(path.join(root, group), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const source = path.join(root, group, entry.name, 'src');
      const files = await readdir(source, { recursive: true }).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const file of files) {
        if (/(?:^|\/)(?:test|tests|fixtures)(?:\/|$)|\.(?:test|spec|test-support)\./.test(file)) {
          misplaced.push(path.relative(root, path.join(source, file)));
        }
      }
    }
  }
  assert.deepEqual(misplaced, [], 'Keep tests and their supporting files in the owning package tests directory.');
});
