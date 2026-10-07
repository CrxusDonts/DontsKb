import { pathToFileURL } from 'node:url';
import { createDatabaseClient } from '../db/client';
import { cleanupUploads, parseCleanupArguments } from '../modules/assets/application/cleanup-uploads';
import { parseAssetStorageConfig } from '../modules/assets/infrastructure/asset-storage-config';
import { DrizzleAssetUploadRepository } from '../modules/assets/infrastructure/drizzle-asset-upload-repository';
import { LocalAssetStorage } from '../modules/assets/infrastructure/local-asset-storage';
import { S3AssetStorage } from '../modules/assets/infrastructure/s3-asset-storage';

export async function main(arguments_ = process.argv.slice(2), environment = process.env) {
  const execute = parseCleanupArguments(arguments_);
  const config = parseAssetStorageConfig(environment);
  if (!environment.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const database = createDatabaseClient(environment.DATABASE_URL);
  const storage = config.driver === 's3' ? new S3AssetStorage(config) : new LocalAssetStorage(config.path);
  try {
    const result = await cleanupUploads({
      uploads: new DrizzleAssetUploadRepository(database.db),
      remove: key => storage.remove(key),
      execute,
    });
    if (result.failed > 0) process.exitCode = 1;
    const summary = execute ? `${result.count} processed, ${result.failed} failed` : `${result.count} candidates`;
    process.stdout.write(`Upload cleanup ${result.mode}: ${summary} (batch limit ${result.limit}).\n`);
  } finally {
    if (storage instanceof S3AssetStorage) storage.close();
    await database.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    // Neither driver nor database errors may expose upstream credentials or signatures.
    process.stderr.write(
      'Upload cleanup failed. Check arguments, storage configuration and database access using signature-safe diagnostics; retry is safe.\n',
    );
    process.exitCode = 1;
  });
}
