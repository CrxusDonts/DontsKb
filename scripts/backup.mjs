#!/usr/bin/env node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

import {
  copyRegularFiles,
  readActiveAssets,
  assertAssetBytes,
  assertAssetInventory,
  createManifest,
  parseDirectoryArgument,
  pgTool,
  postgresEnvironment,
  readMigrationLedger,
  runProcess,
} from './backup-format.mjs';

import { openArchiveStorage } from './s3-operations.mjs';

function requiredEnvironment(name, environment) {
  const value = environment[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function createBackup({
  outputDirectory,
  databaseUrl,
  assetStoragePath,
  assetStorage,
  pgBinDirectory,
  createdAt = new Date(),
}) {
  const destination = path.resolve(outputDirectory);
  await mkdir(destination);
  try {
    await mkdir(path.join(destination, 'assets'));
    const migrations = await readMigrationLedger({ databaseUrl, pgBinDirectory });
    const connection = postgresEnvironment(databaseUrl);
    await runProcess(
      pgTool('pg_dump', pgBinDirectory),
      ['--format=custom', '--file', path.join(destination, 'database.dump')],
      {
        env: connection.environment,
        sensitiveValues: connection.sensitiveValues,
      },
    );
    const inventory = await readActiveAssets({ databaseUrl, pgBinDirectory });
    const assetMimeTypes = new Map(inventory.map(asset => [`assets/${asset.storageKey}`, asset.mimeType]));
    if (assetStorage) {
      for (const asset of inventory) {
        const bytes = await assetStorage.read(asset.storageKey);
        assertAssetBytes(bytes, asset);
        const assetPath = path.join(destination, 'assets', asset.storageKey);
        await mkdir(path.dirname(assetPath), { recursive: true });
        await writeFile(assetPath, bytes, { flag: 'wx' });
      }
    } else {
      await copyRegularFiles(path.resolve(assetStoragePath), path.join(destination, 'assets'));
    }
    const manifest = await createManifest({
      rootDirectory: destination,
      createdAt,
      migrations,
      assetMimeTypes,
    });
    await assertAssetInventory({ manifest, inventory });
    await writeFile(path.join(destination, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, {
      flag: 'wx',
    });
    return manifest;
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
}

export async function main(arguments_ = process.argv.slice(2), environment = process.env) {
  const outputDirectory = parseDirectoryArgument(arguments_, '--output');
  const storage = await openArchiveStorage(environment);
  try {
    const manifest = await createBackup({
      outputDirectory,
      databaseUrl: requiredEnvironment('DATABASE_URL', environment),
      assetStoragePath: storage ? undefined : requiredEnvironment('ASSET_STORAGE_PATH', environment),
      assetStorage: storage,
      pgBinDirectory: environment.PG_BIN_DIR,
    });
    process.stdout.write(`Backup created at ${outputDirectory} (${manifest.files.length} files).\n`);
  } finally {
    storage?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    process.stderr.write(`Backup failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
