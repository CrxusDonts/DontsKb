import { pathToFileURL } from 'node:url';
import { createDatabaseClient } from '../db/client';
import { cleanupAssets, parseAssetCleanupArguments } from '../modules/assets/application/cleanup-assets';
import { parseAssetStorageConfig } from '../modules/assets/infrastructure/asset-storage-config';
import { DrizzleAssetCleanupRepository } from '../modules/assets/infrastructure/drizzle-asset-cleanup-repository';
import { LocalAssetStorage } from '../modules/assets/infrastructure/local-asset-storage';
import { S3AssetStorage } from '../modules/assets/infrastructure/s3-asset-storage';
import { DrizzlePublishingStore } from '../modules/publishing/infrastructure/drizzle-publishing-store';

export async function main(args = process.argv.slice(2), environment = process.env) {
  const execute = parseAssetCleanupArguments(args);
  const config = parseAssetStorageConfig(environment);
  if (!environment.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const database = createDatabaseClient(environment.DATABASE_URL);
  const storage = config.driver === 's3' ? new S3AssetStorage(config) : new LocalAssetStorage(config.path);
  try {
    if (execute) await new DrizzlePublishingStore(database.db).expirePreviews(new Date());
    const result = await cleanupAssets({
      repository: new DrizzleAssetCleanupRepository(database.db),
      remove: key => storage.remove(key),
      execute,
    });
    process.stdout.write(
      `Asset cleanup ${result.mode}: ${result.candidates} candidates, ${result.deleted} deleted, ${result.failed} failed, ${result.blocked} blocked (limit ${result.limit}).\n`,
    );
    if (result.failed || result.blocked) process.exitCode = 1;
  } finally {
    if (storage instanceof S3AssetStorage) storage.close();
    await database.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stderr.write(
      'Asset cleanup failed. Check arguments, storage configuration and database access with credential-safe diagnostics; retry is safe.\n',
    );
    process.exitCode = 1;
  });
}
