#!/usr/bin/env node

import { mkdir, mkdtemp, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  assertAssetDestinationEmpty,
  assertDatabaseEmpty,
  copyRegularFiles,
  parseDirectoryArgument,
  pgTool,
  postgresEnvironment,
  readMigrationLedger,
  runProcess,
  verifyBackup,
} from './backup-format.mjs';

function requiredEnvironment(name, environment) {
  const value = environment[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function restoreBackup({
  inputDirectory,
  databaseUrl,
  assetStoragePath,
  pgBinDirectory,
}) {
  const source = path.resolve(inputDirectory);
  const assetDestination = path.resolve(assetStoragePath);
  const manifest = await verifyBackup(source);
  await assertDatabaseEmpty({ databaseUrl, pgBinDirectory });
  await assertAssetDestinationEmpty(assetDestination);

  const assetParent = path.dirname(assetDestination);
  await mkdir(assetParent, { recursive: true });
  const stagedAssets = await mkdtemp(path.join(assetParent, `.${path.basename(assetDestination)}.restore-`));
  let assetsMoved = false;
  try {
    await copyRegularFiles(path.join(source, 'assets'), stagedAssets);

    const connection = postgresEnvironment(databaseUrl);
    await runProcess(pgTool('pg_restore', pgBinDirectory), [
      '--exit-on-error',
      '--no-owner',
      '--no-privileges',
      '--dbname',
      connection.databaseName,
      path.join(source, 'database.dump'),
    ], {
      env: connection.environment,
      sensitiveValues: connection.sensitiveValues,
    });

    const restoredMigrations = await readMigrationLedger({ databaseUrl, pgBinDirectory });
    if (JSON.stringify(restoredMigrations) !== JSON.stringify(manifest.migrations)) {
      throw new Error('Restored PostgreSQL migration ledger does not match the backup manifest.');
    }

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

export async function main(arguments_ = process.argv.slice(2), environment = process.env) {
  const inputDirectory = parseDirectoryArgument(arguments_, '--input');
  const manifest = await restoreBackup({
    inputDirectory,
    databaseUrl: requiredEnvironment('RESTORE_DATABASE_URL', environment),
    assetStoragePath: requiredEnvironment('RESTORE_ASSET_STORAGE_PATH', environment),
    pgBinDirectory: environment.PG_BIN_DIR,
  });
  process.stdout.write(`Backup restored from ${inputDirectory} (${manifest.files.length} files).\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Restore failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
