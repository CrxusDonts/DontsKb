import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createBackup } from '../../scripts/backup.mjs';
import { createManifest } from '../../scripts/backup-format.mjs';
import { restoreBackup } from '../../scripts/restore.mjs';

const key =
  'workspaces/20000000-0000-4000-8000-000000000001/assets/2026/09/07/50000000-0000-4000-8000-000000000001/original.txt';
const bytes = Buffer.from('immutable history bytes');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const databaseUrl = 'postgresql://test:test@localhost/test';
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'dontskb-s3-ops-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pgBinDirectory = path.join(root, 'bin');
  await mkdir(pgBinDirectory);
  for (const [name, script] of Object.entries({
    psql: `case "$*" in *user_namespaces*) echo empty;; *storage_key*) echo '[{"storageKey":"${key}","size":${bytes.length},"sha256":"${sha256}","mimeType":"text/plain"}]';; *) printf '1\\tmigration\\t1788573600000\\n';; esac`,
    pg_dump: 'while [ "$1" != "--file" ]; do shift; done; shift; printf dump > "$1"',
    pg_restore: 'exit 0',
  })) {
    await writeFile(path.join(pgBinDirectory, name), `#!/bin/sh\n${script}\n`);
    await chmod(path.join(pgBinDirectory, name), 0o755);
  }
  const objects = new Map([
    [key, bytes],
    ['pending-or-unrelated', Buffer.from('skip')],
  ]);
  const storage = {
    driver: 's3',
    async read(k) {
      return objects.get(k);
    },
    async assertEmpty() {
      if (objects.size) throw new Error('Target prefix must be empty.');
    },
    async put(k, value, mimeType) {
      assert.equal(mimeType, 'text/plain');
      if (objects.has(k)) throw new Error('Object exists.');
      objects.set(k, Buffer.from(value));
    },
  };
  return { root, pgBinDirectory, objects, storage, outputDirectory: path.join(root, 'backup') };
}

test('S3 backup uses active database inventory, excludes pending/unrelated bytes and verifies source hash', async t => {
  const f = await fixture(t);
  const manifest = await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  assert.deepEqual(
    manifest.files.filter(file => file.path.startsWith('assets/')).map(file => file.path),
    [`assets/${key}`],
  );
  assert.deepEqual(await readFile(path.join(f.outputDirectory, 'assets', key)), bytes);
  assert.equal(manifest.files.find(file => file.path === `assets/${key}`).sha256, sha256);
  assert.equal(manifest.files.find(file => file.path === `assets/${key}`).mimeType, 'text/plain');
  f.objects.set(key, Buffer.from('corrupted history bytes'));
  await assert.rejects(
    createBackup({ ...f, outputDirectory: path.join(f.root, 'corrupt'), databaseUrl, assetStorage: f.storage }),
    /checksum|size/i,
  );
});

test('S3 restore checks empty targets and restores exact bytes without overwriting', async t => {
  const f = await fixture(t);
  await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  const args = {
    inputDirectory: f.outputDirectory,
    databaseUrl,
    pgBinDirectory: f.pgBinDirectory,
    assetStorage: f.storage,
  };
  await assert.rejects(restoreBackup(args), /empty/i);
  assert.deepEqual(f.objects.get(key), bytes);
  f.objects.clear();
  await restoreBackup(args);
  assert.deepEqual(f.objects.get(key), bytes);
  await assert.rejects(restoreBackup(args), /empty/i);
});

test('restore verifies complete archive before writing; partial failures retain objects and never report success', async t => {
  const f = await fixture(t);
  await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  f.objects.clear();
  const args = {
    inputDirectory: f.outputDirectory,
    databaseUrl,
    pgBinDirectory: f.pgBinDirectory,
    assetStorage: f.storage,
  };
  await writeFile(path.join(f.outputDirectory, 'assets', key), Buffer.alloc(bytes.length));
  await assert.rejects(restoreBackup(args), /checksum/i);
  assert.equal(f.objects.size, 0);
  await writeFile(path.join(f.outputDirectory, 'assets', key), bytes);
  await writeFile(path.join(f.pgBinDirectory, 'pg_restore'), '#!/bin/sh\nexit 8\n');
  await assert.rejects(restoreBackup(args), /partial|fresh empty/i);
  assert.deepEqual(f.objects.get(key), bytes);
  await assert.rejects(restoreBackup(args), /empty/i);
  assert.equal((await readFile(path.join(f.outputDirectory, 'assets', key))).length, bytes.length);
});

for (const state of ['missing', 'size', 'checksum']) {
  test(`local backup rejects ${state} active asset bytes and removes the failed archive`, async t => {
    const f = await fixture(t);
    const assetStoragePath = path.join(f.root, 'local');
    await mkdir(path.dirname(path.join(assetStoragePath, key)), { recursive: true });
    if (state !== 'missing')
      await writeFile(path.join(assetStoragePath, key), Buffer.alloc(state === 'size' ? 1 : bytes.length));
    await assert.rejects(createBackup({ ...f, databaseUrl, assetStoragePath }), /asset|match/i);
    await assert.rejects(readFile(path.join(f.outputDirectory, 'manifest.json')), { code: 'ENOENT' });
  });
}

for (const state of ['missing', 'size', 'checksum', 'mime']) {
  test(`local restore rejects a self-consistent archive with ${state} database asset mismatch`, async t => {
    const f = await fixture(t);
    const original = await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
    const assetPath = path.join(f.outputDirectory, 'assets', key);
    if (state === 'missing') await rm(assetPath);
    else if (state !== 'mime') await writeFile(assetPath, Buffer.alloc(state === 'size' ? 1 : bytes.length));
    const manifest = await createManifest({
      rootDirectory: f.outputDirectory,
      migrations: original.migrations,
      assetMimeTypes: state === 'mime' ? new Map([[`assets/${key}`, 'image/png']]) : new Map(),
    });
    await writeFile(path.join(f.outputDirectory, 'manifest.json'), JSON.stringify(manifest));
    const destination = path.join(f.root, 'restored');
    await assert.rejects(
      restoreBackup({
        inputDirectory: f.outputDirectory,
        databaseUrl,
        pgBinDirectory: f.pgBinDirectory,
        assetStoragePath: destination,
      }),
      /asset|archive/i,
    );
    await assert.rejects(readFile(path.join(destination, key)), { code: 'ENOENT' });
  });
}

test('local backup and legacy version 1 restore preserve active bytes and extra files without requiring MIME metadata', async t => {
  const f = await fixture(t);
  const assetStoragePath = path.join(f.root, 'local');
  await mkdir(path.dirname(path.join(assetStoragePath, key)), { recursive: true });
  await writeFile(path.join(assetStoragePath, key), bytes);
  await writeFile(path.join(assetStoragePath, 'extra.bin'), 'extra');
  const manifest = await createBackup({ ...f, databaseUrl, assetStoragePath });
  for (const file of manifest.files) delete file.mimeType;
  await writeFile(path.join(f.outputDirectory, 'manifest.json'), JSON.stringify(manifest));
  const destination = path.join(f.root, 'restored');
  await restoreBackup({
    inputDirectory: f.outputDirectory,
    databaseUrl,
    pgBinDirectory: f.pgBinDirectory,
    assetStoragePath: destination,
  });
  assert.deepEqual(await readFile(path.join(destination, key)), bytes);
  assert.equal(await readFile(path.join(destination, 'extra.bin'), 'utf8'), 'extra');
});
