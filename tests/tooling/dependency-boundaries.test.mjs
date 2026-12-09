import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
async function files(dir) {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  return (
    await Promise.all(
      entries.map(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return ['node_modules', 'dist'].includes(entry.name) ? [] : files(path);
        return /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
      }),
    )
  ).flat();
}

test('platform, UI kit and packages respect application dependency direction', async () => {
  const paths = (await Promise.all(['apps/web/src/platform', 'packages'].map(files))).flat();
  const violations = [];
  for (const path of paths) {
    const source = await readFile(join(root, path), 'utf8');
    const imports = source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g);
    for (const [, specifier] of imports) {
      const target = specifier.startsWith('.') ? relative(root, resolve(root, dirname(path), specifier)) : specifier;
      if (
        (path.startsWith('apps/web/src/platform/') && /^apps\/web\/src\/(app|features|ui)(\/|$)/.test(target)) ||
        (path.startsWith('packages/ui/src/kit/') && /(^|\/)features(\/|$)/.test(target)) ||
        (path.startsWith('packages/') &&
          (/^apps\//.test(target) || /^@dontskb\/(web|blog|desktop|mobile|cli|browser-extension)(\/|$)/.test(target)))
      ) {
        violations.push(`${path}: ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});
