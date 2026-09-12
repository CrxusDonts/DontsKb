import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repositoryRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

async function workspacePackageDirectories() {
  const packagesRoot = join(repositoryRoot, 'packages');
  const directories = await readdir(packagesRoot, { withFileTypes: true });
  const entries = await Promise.all(
    directories
      .filter(entry => entry.isDirectory())
      .map(async entry => {
        const relativeDirectory = `packages/${entry.name}`;
        const manifest = JSON.parse(await readFile(join(repositoryRoot, relativeDirectory, 'package.json'), 'utf8'));
        return [manifest.name, relativeDirectory];
      }),
  );
  return new Map(entries);
}

for (const appDirectory of ['apps/api', 'apps/web']) {
  test(`${appDirectory} Dockerfile copies every direct workspace dependency before building`, async () => {
    const [manifestText, dockerfile, workspaceDirectories] = await Promise.all([
      readFile(join(repositoryRoot, appDirectory, 'package.json'), 'utf8'),
      readFile(join(repositoryRoot, appDirectory, 'Dockerfile'), 'utf8'),
      workspacePackageDirectories(),
    ]);
    const manifest = JSON.parse(manifestText);
    const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };

    for (const [name, version] of Object.entries(dependencies)) {
      if (typeof version !== 'string' || !version.startsWith('workspace:')) continue;
      const dependencyDirectory = workspaceDirectories.get(name);
      assert.ok(dependencyDirectory, `Unknown workspace dependency ${name}`);
      assert.ok(
        dockerfile.includes(`COPY ${dependencyDirectory}/package.json ${dependencyDirectory}/package.json`),
        `${appDirectory}/Dockerfile must copy the ${name} manifest before installing dependencies`,
      );
      assert.ok(
        dockerfile.includes(`COPY ${dependencyDirectory} ${dependencyDirectory}`),
        `${appDirectory}/Dockerfile must copy the ${name} source before building`,
      );
    }
  });
}
