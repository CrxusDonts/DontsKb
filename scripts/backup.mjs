#!/usr/bin/env node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

import {
  copyRegularFiles,
  createManifest,
  parseDirectoryArgument,
  pgTool,
  postgresEnvironment,
  readMigrationLedger,
  runProcess,
} from './backup-format.mjs';

function requiredEnvironment(name, environment) {
  const value = environment[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function createBackup({
  outputDirectory,
  databaseUrl,
  assetStoragePath,
  pgBinDirectory,
  createdAt = new Date(),
}) {
  const destination = path.resolve(outputDirectory);
  await mkdir(destination);
  try {
    await mkdir(path.join(destination, 'assets'));
    const migrations = await readMigrationLedger({ databaseUrl, pgBinDirectory });
    const connection = postgresEnvironment(databaseUrl);
    await runProcess(pgTool('pg_dump', pgBinDirectory), [
      '--format=custom',
      '--file',
      path.join(destination, 'database.dump'),
    ], {
      env: connection.environment,
      sensitiveValues: connection.sensitiveValues,
    });
    await copyRegularFiles(path.resolve(assetStoragePath), path.join(destination, 'assets'));
    const manifest = await createManifest({
      rootDirectory: destination,
      createdAt,
      migrations,
    });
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
  const manifest = await createBackup({
    outputDirectory,
    databaseUrl: requiredEnvironment('DATABASE_URL', environment),
    assetStoragePath: requiredEnvironment('ASSET_STORAGE_PATH', environment),
    pgBinDirectory: environment.PG_BIN_DIR,
  });
  process.stdout.write(`Backup created at ${outputDirectory} (${manifest.files.length} files).\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Backup failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
