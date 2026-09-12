import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../../scripts/check-typescript-deprecations.mjs', import.meta.url));

async function write(root, path, content) {
  const destination = join(root, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, content);
}

async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-typescript-deprecations-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(
    root,
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'Bundler',
        target: 'ES2022',
        strict: true,
      },
      include: ['src'],
    }),
  );
  await write(
    root,
    'src/deprecated.ts',
    `/** @deprecated Use currentFn. */
export function oldFn() {}
export function currentFn() {}
export interface LegacyShape {
  /** @deprecated Use currentValue. */
  oldValue: number;
  currentValue: number;
}
`,
  );
  await write(
    root,
    'src/use.ts',
    `import { oldFn as run, type LegacyShape } from './deprecated.js';
import { stable } from 'fixture-dependency';

run();
const value = { oldValue: 1, currentValue: stable } as LegacyShape;
value.oldValue;
`,
  );
  await write(
    root,
    'src/clean.ts',
    `const oldFn = () => 1;
const oldValue = oldFn();
export { oldFn, oldValue };
`,
  );
  await write(
    root,
    'node_modules/fixture-dependency/package.json',
    JSON.stringify({ name: 'fixture-dependency', type: 'module', exports: './index.ts' }),
  );
  await write(
    root,
    'node_modules/fixture-dependency/index.ts',
    `/** @deprecated Dependency-internal legacy API. */
function internalOld() {}
internalOld();
export const stable = 2;
`,
  );
  return root;
}

function runCheck(root) {
  return spawnSync(process.execPath, [script, '--project', join(root, 'tsconfig.json')], {
    cwd: root,
    encoding: 'utf8',
  });
}

test('reports semantic deprecated imports, aliased calls and properties while ignoring names and dependency internals', async t => {
  const root = await createFixture(t);

  const result = runCheck(root);

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /src\/use\.ts:1:10.*oldFn/);
  assert.match(result.stdout, /src\/use\.ts:4:1.*run/);
  assert.match(result.stdout, /src\/use\.ts:6:7.*oldValue/);
  assert.doesNotMatch(result.stdout, /src\/clean\.ts|node_modules/);
});
