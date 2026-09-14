import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const repositoryRoot = resolve(import.meta.dirname, '../..');

test('browser extension distribution publishes a verified archive from main and dedicated version tags', async () => {
  const workflow = await readFile(resolve(repositoryRoot, '.github/workflows/release-browser-extension.yml'), 'utf8');

  assert.match(workflow, /branches:\s*\[main\]/);
  assert.match(workflow, /tags:\s*\[['"]browser-extension-v\*['"]\]/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /permissions:\s*\n\s+contents: read/);
  assert.match(workflow, /corepack pnpm --filter @dontskb\/sdk build/);
  assert.match(workflow, /corepack pnpm --filter @dontskb\/browser-extension build/);
  assert.match(workflow, /tests\/artifact\/release\.test\.mjs/);
  assert.ok(workflow.indexOf('tests/artifact/release.test.mjs') < workflow.indexOf('actions/upload-artifact'));
  assert.match(workflow, /if: startsWith\(github\.ref, 'refs\/tags\/browser-extension-v'\)/);
  assert.match(workflow, /permissions:\s*\n\s+contents: write/);
  assert.match(workflow, /gh release create/);
});

test('extension release tag is checked against the manifest version before publishing', async () => {
  const workflow = await readFile(resolve(repositoryRoot, '.github/workflows/release-browser-extension.yml'), 'utf8');
  const manifest = JSON.parse(
    await readFile(resolve(repositoryRoot, 'apps/browser-extension/public/manifest.json'), 'utf8'),
  );

  assert.match(workflow, /browser-extension-v\$extension_version/);
  assert.match(workflow, /--verify-tag/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+(?:\.\d+)?$/);
});
