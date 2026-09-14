import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

async function filesBelow(root, directory = root) {
  const paths = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) paths.push(...(await filesBelow(root, path)));
    else paths.push(relative(root, path).replaceAll('\\', '/'));
  }
  return paths.sort();
}

test('release archive exactly packages the loadable extension and a matching checksum', async () => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'dontskb-browser-extension-release-'));
  try {
    const { buildBrowserExtensionRelease } = await import('../../scripts/build-release.mjs');
    const sourceDirectory = fileURLToPath(new URL('../../dist/', import.meta.url));
    const first = await buildBrowserExtensionRelease({ sourceDirectory, outputDirectory });
    const secondOutput = join(outputDirectory, 'repeat');
    const second = await buildBrowserExtensionRelease({ sourceDirectory, outputDirectory: secondOutput });
    const { strFromU8, unzipSync } = await import('fflate');
    const archiveBytes = await readFile(first.archivePath);
    const archive = unzipSync(archiveBytes);
    const manifest = JSON.parse(strFromU8(archive['manifest.json']));

    assert.equal(basename(first.archivePath), `dontskb-browser-extension-v${manifest.version}.zip`);
    assert.deepEqual(Object.keys(archive).sort(), await filesBelow(sourceDirectory));
    assert.ok(archive[manifest.background.service_worker]);
    assert.ok(archive[manifest.action.default_popup]);
    for (const path of Object.values(manifest.icons)) assert.ok(archive[path]);
    assert.equal(
      await readFile(first.checksumPath, 'utf8'),
      `${createHash('sha256').update(archiveBytes).digest('hex')}  ${basename(first.archivePath)}\n`,
    );
    assert.deepEqual(await readFile(first.archivePath), await readFile(second.archivePath));
    assert.equal(
      Object.keys(archive).some(path => /(?:^|\/)(?:\.env[^/]*|[^/]+\.(?:ts|tsx|map))$/.test(path)),
      false,
    );
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});
