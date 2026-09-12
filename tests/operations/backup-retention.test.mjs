import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createManifest } from '../../scripts/backup-format.mjs';
import { pruneBackups } from '../../scripts/prune-backups.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'retention-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (let n = 1; n <= 5; n++) {
    const directory = path.join(root, `backup-${n}`);
    await mkdir(path.join(directory, 'assets'), { recursive: true });
    await writeFile(path.join(directory, 'database.dump'), `database ${n}`);
    const manifest = await createManifest({
      rootDirectory: directory,
      createdAt: new Date(`2026-01-0${n}T00:00:00Z`),
      migrations: [],
    });
    await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));
  }
  return root;
}
test('dry run preserves files; execute keeps the newest three verified archives', async t => {
  const root = await fixture(t);
  const preview = await pruneBackups(root);
  assert.deepEqual(preview.retained, ['backup-5', 'backup-4', 'backup-3']);
  assert.deepEqual(preview.removed, ['backup-2', 'backup-1']);
  assert.equal((await readdir(root)).length, 5);
  await pruneBackups(root, { execute: true });
  assert.deepEqual((await readdir(root)).sort(), ['backup-3', 'backup-4', 'backup-5']);
});
test('corrupt, incomplete, pinned and symbolic-link entries cannot displace good archives or be deleted', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'backup-5/database.dump'), 'corrupted');
  await writeFile(path.join(root, 'backup-1/.keep'), 'manual hold');
  await mkdir(path.join(root, 'incomplete'));
  await symlink(path.join(root, 'backup-4'), path.join(root, 'linked'));
  const result = await pruneBackups(root, { execute: true });
  assert.deepEqual(result.retained, ['backup-4', 'backup-3', 'backup-2']);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.protected, ['backup-1']);
  assert.deepEqual(result.skipped.sort(), ['backup-5', 'incomplete', 'linked']);
  await assert.rejects(pruneBackups(root, { execute: true, keep: 0 }));
});
