import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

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

for (const dockerfilePath of [
  'apps/api/Dockerfile',
  'apps/web/Dockerfile',
  'ops/backup.Dockerfile',
  'apps/blog/Dockerfile',
]) {
  test(`${dockerfilePath} supplies workspace manifests required by every copied manifest`, async () => {
    const dockerfile = await readFile(join(repositoryRoot, dockerfilePath), 'utf8');
    const beforeInstall = dockerfile.split('RUN corepack pnpm install')[0];
    const copied = [...beforeInstall.matchAll(/^COPY (\S+)\/package\.json \S+\/package\.json$/gm)].map(
      match => match[1],
    );
    const workspaceDirectories = await workspacePackageDirectories();
    for (const directory of copied) {
      const manifest = JSON.parse(await readFile(join(repositoryRoot, directory, 'package.json'), 'utf8'));
      for (const [name, version] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
        if (typeof version !== 'string' || !version.startsWith('workspace:')) continue;
        assert.ok(
          copied.includes(workspaceDirectories.get(name)),
          `${dockerfilePath} install requires ${name} because it includes ${directory}/package.json`,
        );
      }
    }
  });
}
for (const appDirectory of ['apps/api', 'apps/web', 'apps/blog']) {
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
