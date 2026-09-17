import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const modules = path.join(root, 'apps/api/src/modules');

async function typescriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true });
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
    .map(entry => path.join(entry.parentPath, entry.name));
}

test('domain and application layers do not import infrastructure or HTTP adapters', async () => {
  const violations = [];
  for (const file of await typescriptFiles(modules)) {
    const relative = path.relative(root, file);
    if (!relative.includes('/domain/') && !relative.includes('/application/')) continue;
    const source = await readFile(file, 'utf8');
    if (/from\s+['"][^'"]*(?:infrastructure|interfaces\/http|\/db\/)[^'"]*['"]/.test(source)) violations.push(relative);
  }
  assert.deepEqual(violations, [], 'Domain and application code must depend on ports, not outer adapters.');
});

test('database connection ownership stays in the top-level database module', async () => {
  const files = await typescriptFiles(path.join(root, 'apps/api/src'));
  const creators = [];
  const legacyImports = [];
  for (const file of files) {
    const relative = path.relative(root, file);
    const source = await readFile(file, 'utf8');
    if (relative.endsWith('.module.ts') && source.includes('createDatabaseClient(')) creators.push(relative);
    if (/knowledge\/infrastructure\/database-connection|knowledge\.tokens['"].*DATABASE_CLIENT/s.test(source))
      legacyImports.push(relative);
  }
  assert.deepEqual(creators, ['apps/api/src/db/database.module.ts']);
  assert.deepEqual(legacyImports, []);
});

test('business modules use explicit public boundaries instead of another module private infrastructure', async () => {
  const violations = [];
  for (const file of await typescriptFiles(modules)) {
    const owner = path.relative(modules, file).split(path.sep)[0];
    const source = await readFile(file, 'utf8');
    for (const [, specifier] of source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
      if (!specifier.startsWith('.')) continue;
      const resolved = path.relative(modules, path.resolve(path.dirname(file), specifier)).split(path.sep);
      if (resolved[0] !== '..' && resolved[0] !== owner && resolved[1] === 'infrastructure') {
        violations.push(`${path.relative(root, file)} -> ${specifier}`);
      }
    }
  }
  assert.deepEqual(
    violations,
    [],
    'Cross-module storage/tracing composition must have an explicit public entry point.',
  );
});
