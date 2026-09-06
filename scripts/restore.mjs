#!/usr/bin/env node

import { mkdir, mkdtemp, readFile, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  assertAssetDestinationEmpty,
  assertAssetBytes,
  readActiveAssets,
  assertDatabaseEmpty,
  copyRegularFiles,
  parseDirectoryArgument,
  pgTool,
  postgresEnvironment,
  readMigrationLedger,
  runProcess,
  verifyBackup,
} from './backup-format.mjs';

import { openArchiveStorage } from './s3-operations.mjs';

function requiredEnvironment(name, environment) {
  const value = environment[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function restoreBackup({
  inputDirectory,
  databaseUrl,
  assetStoragePath,
  assetStorage,
  pgBinDirectory,
}) {
  const source = path.resolve(inputDirectory);
  const assetDestination = assetStorage ? undefined : path.resolve(assetStoragePath);
  const manifest = await verifyBackup(source);
  await assertDatabaseEmpty({ databaseUrl, pgBinDirectory });
  if (assetStorage) {
    // Validate every logical key before touching either target (including legacy archives).
    for (const file of manifest.files.filter((file) => file.path.startsWith('assets/'))) {
      if (!/^assets\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(file.path)) {
        throw new Error('S3 restore requires canonical UUID asset storage keys.');
      }
    }
    await assetStorage.assertEmpty();
    try {
      for (const file of manifest.files.filter((file) => file.path.startsWith('assets/'))) {
        const key = file.path.slice('assets/'.length);
        const bytes = await readFile(path.join(source, file.path));
        assertAssetBytes(bytes, file);
        await assetStorage.put(key, bytes, file.mimeType);
        assertAssetBytes(await assetStorage.read(key), file);
      }
      await restoreDatabase({ source, databaseUrl, pgBinDirectory, manifest });
      const inventory = await readActiveAssets({ databaseUrl, pgBinDirectory });
      for (const asset of inventory) {
        const file = manifest.files.find((entry) => entry.path === `assets/${asset.storageKey}`);
        if (!file || file.size !== asset.size || file.sha256 !== asset.sha256 || (file.mimeType !== undefined && file.mimeType !== asset.mimeType)) {
          throw new Error('Restored active asset metadata does not match the archive.');
        }
      }
      return manifest;
    } catch {
      throw new Error('Restore failed; partial database or objects may remain. No target data was deleted. Use fresh empty targets and investigate before retrying.');
    }
  }
  await assertAssetDestinationEmpty(assetDestination);

  const assetParent = path.dirname(assetDestination);
  await mkdir(assetParent, { recursive: true });
  const stagedAssets = await mkdtemp(path.join(assetParent, `.${path.basename(assetDestination)}.restore-`));
  let assetsMoved = false;
  try {
    await copyRegularFiles(path.join(source, 'assets'), stagedAssets);

    await restoreDatabase({ source, databaseUrl, pgBinDirectory, manifest });

    await assertAssetDestinationEmpty(assetDestination);
    try {
      await rmdir(assetDestination);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await rename(stagedAssets, assetDestination);
    assetsMoved = true;
    return manifest;
  } finally {
    if (!assetsMoved) await rm(stagedAssets, { recursive: true, force: true });
  }
}

async function restoreDatabase({ source, databaseUrl, pgBinDirectory, manifest }) {
  const connection = postgresEnvironment(databaseUrl);
  await runProcess(pgTool('pg_restore', pgBinDirectory), [
    '--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges',
    '--dbname', connection.databaseName, path.join(source, 'database.dump'),
  ], { env: connection.environment, sensitiveValues: connection.sensitiveValues });
  const restoredMigrations = await readMigrationLedger({ databaseUrl, pgBinDirectory });
  if (JSON.stringify(restoredMigrations) !== JSON.stringify(manifest.migrations)) {
    throw new Error('Restored PostgreSQL migration ledger does not match the backup manifest.');
  }
}

export async function main(arguments_ = process.argv.slice(2), environment = process.env) {
  const inputDirectory = parseDirectoryArgument(arguments_, '--input');
  const storage = await openArchiveStorage(environment, { restore: true });
  try {
    const manifest = await restoreBackup({
      inputDirectory,
      databaseUrl: requiredEnvironment('RESTORE_DATABASE_URL', environment),
      assetStoragePath: storage ? undefined : requiredEnvironment('RESTORE_ASSET_STORAGE_PATH', environment),
      assetStorage: storage,
      pgBinDirectory: environment.PG_BIN_DIR,
    });
    process.stdout.write(`Backup restored from ${inputDirectory} (${manifest.files.length} files).\n`);
  } finally { storage?.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Restore failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
