import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  FORMAT_VERSION,
  assertAssetDestinationEmpty,
  assertDatabaseEmpty,
  createManifest,
  parseDirectoryArgument,
  runProcess,
  verifyBackup,
} from './backup-format.mjs';

const temporaryDirectories = new Set();
const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

async function temporaryDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-backup-test-'));
  temporaryDirectories.add(directory);
  return directory;
}

test.afterEach(async () => {
  await Promise.all([...temporaryDirectories].map((directory) => rm(directory, { recursive: true, force: true })));
  temporaryDirectories.clear();
});

async function writeValidBackup() {
  const directory = await temporaryDirectory();
  await mkdir(path.join(directory, 'assets', 'workspace-1'), { recursive: true });
  await writeFile(path.join(directory, 'database.dump'), 'dump');
  await writeFile(path.join(directory, 'assets', 'workspace-1', 'asset.bin'), 'asset-bytes');
  const manifest = {
    formatVersion: 1,
    createdAt: '2026-09-05T01:02:03.000Z',
    migrations: [{ id: 1, hash: 'migration-hash', createdAt: 1788573600000 }],
    files: [
      {
        path: 'database.dump',
        size: 4,
        sha256: 'b6ca0868bca6a2926b70aa1a71592038d9030fe26d4214edcfbd6cf41f2f4654',
      },
      {
        path: 'assets/workspace-1/asset.bin',
        size: 11,
        sha256: 'c092df87ad240efa9f032f792b57f5d3812a833b47de33172f59cf70ee2f01c4',
      },
    ],
  };
  await writeFile(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { directory, manifest };
}

test('parses exactly one required directory option', () => {
  assert.equal(parseDirectoryArgument(['--output', '/backup/new'], '--output'), '/backup/new');
  assert.throws(() => parseDirectoryArgument([], '--output'), /--output/);
  assert.throws(() => parseDirectoryArgument(['--input'], '--input'), /value/i);
  assert.throws(() => parseDirectoryArgument(['--output', 'one', '--output', 'two'], '--output'), /once/i);
  assert.throws(() => parseDirectoryArgument(['--output', 'one', '--unexpected'], '--output'), /unexpected/i);
});

test('creates a version 1 manifest containing the dump and every asset checksum', async () => {
  const rootDirectory = await temporaryDirectory();
  await mkdir(path.join(rootDirectory, 'assets', 'nested'), { recursive: true });
  await writeFile(path.join(rootDirectory, 'database.dump'), 'dump');
  await writeFile(path.join(rootDirectory, 'assets', 'nested', 'asset.bin'), 'asset-bytes');

  const manifest = await createManifest({
    rootDirectory,
    createdAt: new Date('2026-09-05T01:02:03.000Z'),
    migrations: [{ id: 1, hash: 'migration-hash', createdAt: 1788573600000 }],
  });

  assert.equal(FORMAT_VERSION, 1);
  assert.equal(manifest.formatVersion, 1);
  assert.deepEqual(manifest.files, [
    {
      path: 'assets/nested/asset.bin',
      size: 11,
      sha256: 'c092df87ad240efa9f032f792b57f5d3812a833b47de33172f59cf70ee2f01c4',
    },
    {
      path: 'database.dump',
      size: 4,
      sha256: 'b6ca0868bca6a2926b70aa1a71592038d9030fe26d4214edcfbd6cf41f2f4654',
    },
  ]);
});

test('verifies a complete backup and rejects checksum or size corruption', async () => {
  const { directory, manifest } = await writeValidBackup();
  assert.deepEqual(await verifyBackup(directory), manifest);

  await writeFile(path.join(directory, 'assets', 'workspace-1', 'asset.bin'), 'asset-bytez');
  await assert.rejects(verifyBackup(directory), /checksum/i);

  const truncated = await writeValidBackup();
  await writeFile(path.join(truncated.directory, 'assets', 'workspace-1', 'asset.bin'), 'short');
  await assert.rejects(verifyBackup(truncated.directory), /size/i);
});

test('rejects missing and unlisted backup files', async () => {
  const missing = await writeValidBackup();
  await rm(path.join(missing.directory, 'database.dump'));
  await assert.rejects(verifyBackup(missing.directory), /missing/i);

  const extra = await writeValidBackup();
  await writeFile(path.join(extra.directory, 'assets', 'unexpected.bin'), 'extra');
  await assert.rejects(verifyBackup(extra.directory), /not listed/i);
});

test('rejects unknown manifest formats and path traversal before reading files', async () => {
  const unknown = await writeValidBackup();
  unknown.manifest.formatVersion = 2;
  await writeFile(path.join(unknown.directory, 'manifest.json'), JSON.stringify(unknown.manifest));
  await assert.rejects(verifyBackup(unknown.directory), /format version/i);

  const traversal = await writeValidBackup();
  traversal.manifest.files[1].path = '../outside';
  await writeFile(path.join(traversal.directory, 'manifest.json'), JSON.stringify(traversal.manifest));
  await assert.rejects(verifyBackup(traversal.directory), /unsafe.*path/i);
});

test('refuses nonempty asset and database destinations', async () => {
  const assetDirectory = await temporaryDirectory();
  await writeFile(path.join(assetDirectory, 'existing.bin'), 'user-data');
  await assert.rejects(assertAssetDestinationEmpty(assetDirectory), /empty/i);

  const pgBinDirectory = await temporaryDirectory();
  const fakePsql = path.join(pgBinDirectory, 'psql');
  await writeFile(fakePsql, '#!/bin/sh\nprintf "nonempty\\n"\n');
  await chmod(fakePsql, 0o755);
  await assert.rejects(assertDatabaseEmpty({
    databaseUrl: 'postgresql://owner:top-secret@database:5432/destination',
    pgBinDirectory,
  }), /empty/i);
});

test('reports subprocess failures without exposing credentials', async () => {
  const password = 'do-not-print-this-password';
  await assert.rejects(
    runProcess(process.execPath, [
      '-e',
      'process.stderr.write(process.env.PGPASSWORD); process.exit(7)',
    ], {
      env: { ...process.env, PGPASSWORD: password },
      sensitiveValues: [password],
    }),
    (error) => {
      assert.match(error.message, /exit code 7/i);
      assert.match(error.message, /\[redacted\]/i);
      assert.doesNotMatch(error.message, new RegExp(password));
      return true;
    },
  );
});

test('production API and operations use a replaceable child inside the same asset volume', async () => {
  const { stdout } = await execFileAsync('docker', [
    'compose',
    '--env-file',
    '.env.production.example',
    '-f',
    'compose.production.yaml',
    '--profile',
    'operations',
    'config',
    '--format',
    'json',
  ], { cwd: repositoryRoot });
  const configuration = JSON.parse(stdout);
  const api = configuration.services.api;
  const operations = configuration.services.operations;
  const apiAssetVolume = api.volumes.find((volume) => volume.source === 'asset-data');
  const operationsAssetVolume = operations.volumes.find((volume) => volume.source === 'asset-data');

  assert.equal(apiAssetVolume.target, operationsAssetVolume.target);
  assert.equal(api.environment.ASSET_STORAGE_PATH, operations.environment.ASSET_STORAGE_PATH);
  assert.equal(api.environment.ASSET_STORAGE_PATH, operations.environment.RESTORE_ASSET_STORAGE_PATH);
  assert.notEqual(api.environment.ASSET_STORAGE_PATH, apiAssetVolume.target);
  assert.equal(path.posix.dirname(api.environment.ASSET_STORAGE_PATH), apiAssetVolume.target);
});
