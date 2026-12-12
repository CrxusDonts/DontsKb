import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { updateCli } from '../../src/update.js';

const exec = promisify(execFile);
let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'dontskb-update-test-')));
  vi.stubEnv('XDG_CACHE_HOME', join(root, 'cache'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
const release = (tag_name: string, draft = false, prerelease = false) => ({ tag_name, draft, prerelease });

it('searches every release page for the numerically newest stable CLI, without a KB profile', async () => {
  const page = Array.from({ length: 100 }, () => release('desktop-v9.0.0'));
  page[0] = release('v8.0.0', true);
  page[1] = release('v7.0.0', false, true);
  page[2] = release('v9.0.0-java');
  page[3] = release('v1.9.0');
  const http = vi.fn<typeof fetch>(async url =>
    Response.json(String(url).endsWith('page=1') ? page : [release('v1.10.0'), release('v2.0.0-rc.1')]),
  );
  const result = await updateCli('1.9.0', true, http);
  expect(result).toMatchObject({
    status: 'available',
    installation: 'source',
    currentVersion: '1.9.0',
    latestVersion: '1.10.0',
  });
  expect(result.releaseUrl).toMatch(/\/v1.10.0$/);
  expect(http).toHaveBeenCalledTimes(2);
  for (const [, options] of http.mock.calls) expect(new Headers(options?.headers).has('authorization')).toBe(false);
});

it('does not install on equal or ahead versions and provides guidance for an unmanaged copy', async () => {
  const http = vi.fn<typeof fetch>(async () => Response.json([release('v1.0.0')]));
  expect((await updateCli('1.0.0', false, http)).status).toBe('current');
  expect((await updateCli('1.0.1', false, http)).status).toBe('ahead');
  await expect(
    updateCli('0.9.0', false, http, { kind: 'portable', bundle: root, store: undefined }),
  ).rejects.toMatchObject({
    code: 'usage',
    nextAction: expect.stringContaining('install.sh'),
  });
  expect(http).toHaveBeenCalledTimes(3);
});

it('never reports an unavailable release source as up to date', async () => {
  await expect(
    updateCli('1.0.0', true, async () => {
      throw new Error('offline');
    }),
  ).rejects.toMatchObject({ code: 'network' });
  await expect(updateCli('1.0.0', true, async () => Response.json([]))).rejects.toMatchObject({ code: 'not_found' });
});

it('checks, rejects a damaged archive, then installs the verified CLI and linked Skills together', async () => {
  const store = join(root, '.dontskb-cli');
  const bundle = join(store, 'releases', 'old');
  const staged = join(root, 'package');
  for (const [path, version] of [
    [bundle, '1.0.0'],
    [staged, '1.1.0'],
  ] as const) {
    await mkdir(join(path, 'skills', 'example'), { recursive: true });
    await writeFile(
      join(path, 'dontskb'),
      `#!/bin/sh\ncase "$1" in\n--version) echo '${version}';;\n--help) echo 'DontsApp CLI (java-v1)' ;;\nesac\n`,
      { mode: 0o755 },
    );
    await writeFile(join(path, 'skills/example/SKILL.md'), version);
  }
  await symlink('releases/old', join(store, 'current'));
  await symlink('.dontskb-cli/current/dontskb', join(root, 'dontskb'));
  await symlink(join(store, 'current/skills/example'), join(root, 'active-skill'));
  const archiveName = `dontskb-${process.platform}-${process.arch}.tar.gz`;
  const archiveFile = join(root, archiveName);
  await exec('tar', ['-czf', archiveFile, '-C', staged, 'dontskb', 'skills']);
  const bytes = await readFile(archiveFile);
  let digest = '0'.repeat(64);
  const http = vi.fn<typeof fetch>(async url => {
    if (String(url).includes('api.github.com')) return Response.json([release('v1.1.0')]);
    if (String(url).endsWith('SHA256SUMS')) return new Response(`${digest}  ${archiveName}\n`);
    if (String(url).endsWith(archiveName)) return new Response(Uint8Array.from(bytes));
    throw new Error('unexpected URL');
  });
  const installation = { kind: 'managed' as const, store, bundle };
  expect((await updateCli('1.0.0', true, http, installation)).status).toBe('available');
  expect(http).toHaveBeenCalledTimes(1);

  await expect(updateCli('1.0.0', false, http, installation)).rejects.toMatchObject({ code: 'local_io' });
  expect(await readlink(join(store, 'current'))).toBe('releases/old');
  expect(await readFile(join(root, 'active-skill/SKILL.md'), 'utf8')).toBe('1.0.0');

  digest = createHash('sha256').update(bytes).digest('hex');
  expect(await updateCli('1.0.0', false, http, installation)).toMatchObject({
    status: 'updated',
    previousVersion: '1.0.0',
    currentVersion: '1.1.0',
  });
  expect((await exec(join(root, 'dontskb'), ['--version'])).stdout.trim()).toBe('1.1.0');
  expect(await readFile(join(root, 'active-skill/SKILL.md'), 'utf8')).toBe('1.1.0');
  http.mockClear();
  expect((await updateCli('1.0.0', false, http, installation)).status).toBe('current');
  expect(http).toHaveBeenCalledTimes(1);
});
