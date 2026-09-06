import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createBackup } from '../../scripts/backup.mjs';
import { restoreBackup } from '../../scripts/restore.mjs';

const key = 'workspaces/20000000-0000-4000-8000-000000000001/assets/2026/09/07/50000000-0000-4000-8000-000000000001/original.txt';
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
  const objects = new Map([[key, bytes], ['pending-or-unrelated', Buffer.from('skip')]]);
  const storage = {
    driver: 's3',
    async read(k) { return objects.get(k); },
    async assertEmpty() { if (objects.size) throw new Error('Target prefix must be empty.'); },
    async put(k, value, mimeType) { assert.equal(mimeType, 'text/plain'); if (objects.has(k)) throw new Error('Object exists.'); objects.set(k, Buffer.from(value)); },
  };
  return { root, pgBinDirectory, objects, storage, outputDirectory: path.join(root, 'backup') };
}

test('S3 backup uses active database inventory, excludes pending/unrelated bytes and verifies source hash', async (t) => {
  const f = await fixture(t);
  const manifest = await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  assert.deepEqual(manifest.files.filter(file => file.path.startsWith('assets/')).map(file => file.path), [`assets/${key}`]);
  assert.deepEqual(await readFile(path.join(f.outputDirectory, 'assets', key)), bytes);
  assert.equal(manifest.files.find((file) => file.path === `assets/${key}`).sha256, sha256);
  assert.equal(manifest.files.find((file) => file.path === `assets/${key}`).mimeType, 'text/plain');
  f.objects.set(key, Buffer.from('corrupted history bytes'));
  await assert.rejects(createBackup({ ...f, outputDirectory: path.join(f.root, 'corrupt'), databaseUrl, assetStorage: f.storage }), /checksum|size/i);
});

test('S3 restore checks empty targets and restores exact bytes without overwriting', async (t) => {
  const f = await fixture(t);
  await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  const args = { inputDirectory: f.outputDirectory, databaseUrl, pgBinDirectory: f.pgBinDirectory, assetStorage: f.storage };
  await assert.rejects(restoreBackup(args), /empty/i);
  assert.deepEqual(f.objects.get(key), bytes);
  f.objects.clear();
  await restoreBackup(args);
  assert.deepEqual(f.objects.get(key), bytes);
  await assert.rejects(restoreBackup(args), /empty/i);
});

test('restore verifies complete archive before writing; partial failures retain objects and never report success', async (t) => {
  const f = await fixture(t);
  await createBackup({ ...f, databaseUrl, assetStorage: f.storage });
  f.objects.clear();
  const args = { inputDirectory: f.outputDirectory, databaseUrl, pgBinDirectory: f.pgBinDirectory, assetStorage: f.storage };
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
