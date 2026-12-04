import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const repositoryRoot = resolve(import.meta.dirname, '../..');

test('CLI release targets cover supported macOS and Linux architectures', async () => {
  const { releaseTargets } = await import('../../apps/cli/scripts/release-targets.mjs');
  assert.deepEqual(releaseTargets, [
    { platform: 'darwin-arm64', bunTarget: 'bun-darwin-arm64' },
    { platform: 'darwin-x64', bunTarget: 'bun-darwin-x64' },
    { platform: 'linux-x64', bunTarget: 'bun-linux-x64' },
    { platform: 'linux-arm64', bunTarget: 'bun-linux-arm64' },
  ]);
  assert.equal(new Set(releaseTargets.map(({ platform }) => platform)).size, releaseTargets.length);
});

test('CLI release workflow is tag-only and publishes checksummed installer assets', async () => {
  const workflow = await readFile(resolve(repositoryRoot, '.github/workflows/release-cli.yml'), 'utf8');
  const builder = await readFile(resolve(repositoryRoot, 'apps/cli/scripts/build-release.mjs'), 'utf8');
  assert.match(workflow, /tags:\s*\[['"]v\*['"]\]/);
  assert.doesNotMatch(workflow, /branches:/);
  assert.match(workflow, /permissions:\s*\n\s+contents: write/);
  assert.match(builder, /SHA256SUMS/);
  assert.match(builder, /scripts\/install-cli\.sh/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /--latest=false\s+\\/);
  assert.match(workflow, /scripts\/generate-release-notes\.mjs/);
});

test('CLI package and executable report the same release version', async () => {
  const packageJson = JSON.parse(await readFile(resolve(repositoryRoot, 'apps/cli/package.json'), 'utf8'));
  const source = await readFile(resolve(repositoryRoot, 'apps/cli/src/cli.ts'), 'utf8');
  const match = source.match(/CLI_VERSION = '([^']+)'/);
  assert.ok(match, 'CLI_VERSION must be declared in cli.ts');
  assert.match(packageJson.version, /^\d+\.\d+\.\d+$/);
  assert.equal(match[1], packageJson.version);
});

test('release workflow builds SDK and packages release archives before publishing without running CI tests', async () => {
  const workflow = await readFile(resolve(repositoryRoot, '.github/workflows/release-cli.yml'), 'utf8');
  assert.match(workflow, /turbo run build --filter=@dontskb\/sdk/);
  assert.doesNotMatch(workflow, /turbo run test|node --test/);
  assert.ok(workflow.indexOf('apps/cli/scripts/build-release.mjs') < workflow.indexOf('gh release create'));
});

test('CLI release keeps its opaque-session process regression suite', async () => {
  const source = await readFile(resolve(repositoryRoot, 'apps/cli/tests/process/cli-process.test.ts'), 'utf8');
  assert.match(source, /profilePaths/);
  assert.match(source, /java-opaque-v1/);
});
