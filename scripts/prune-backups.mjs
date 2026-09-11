import { lstat, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyBackup } from './backup-format.mjs';

async function noLinks(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    const info = await lstat(file);
    if (info.isSymbolicLink()) throw new Error('Backup contains a symbolic link.');
    if (info.isDirectory()) await noLinks(file);
    else if (!info.isFile()) throw new Error('Backup contains a non-regular file.');
  }
}

// Caller must hold the same maintenance lock used for backup creation.
export async function pruneBackups(root, { execute = false, keep = 3 } = {}) {
  if (!Number.isInteger(keep) || keep < 1) throw new Error('Keep must be a positive integer.');
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Expected a real backup directory.');
  const valid = [],
    protectedNames = [],
    skipped = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      skipped.push(entry.name);
      continue;
    }
    const directory = path.join(root, entry.name);
    try {
      await lstat(path.join(directory, '.keep'));
      protectedNames.push(entry.name);
      continue;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        skipped.push(entry.name);
        continue;
      }
    }
    try {
      await noLinks(directory);
      const manifest = await verifyBackup(directory);
      const time = Date.parse(manifest.createdAt);
      if (!Number.isFinite(time)) throw new Error('Invalid backup date.');
      valid.push({ name: entry.name, time });
    } catch {
      skipped.push(entry.name);
    }
  }
  valid.sort((a, b) => b.time - a.time || a.name.localeCompare(b.name));
  const retained = valid.slice(0, keep).map(item => item.name);
  const removed = valid.slice(keep).map(item => item.name);
  if (execute) for (const name of removed) await rm(path.join(root, name), { recursive: true });
  return { execute, retained, removed, protected: protectedNames, skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!(args.length === 2 || args.length === 3) || args[0] !== '--root' || (args[2] && args[2] !== '--execute')) {
    console.error('Usage: node scripts/prune-backups.mjs --root DIRECTORY [--execute]');
    process.exitCode = 1;
  } else {
    pruneBackups(path.resolve(args[1]), { execute: args[2] === '--execute' })
      .then(result => console.log(JSON.stringify(result)))
      .catch(() => {
        console.error('Backup retention failed; inspect the backup directory.');
        process.exitCode = 1;
      });
  }
}
