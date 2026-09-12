import { pathToFileURL } from 'node:url';
import { createDatabaseClient } from '../db/client';
import { cleanupUploads, parseCleanupArguments } from '../modules/assets/application/cleanup-uploads';
import { parseAssetStorageConfig } from '../modules/assets/infrastructure/asset-storage-config';
import { DrizzleAssetUploadRepository } from '../modules/assets/infrastructure/drizzle-asset-upload-repository';
import { S3AssetStorage } from '../modules/assets/infrastructure/s3-asset-storage';

export async function main(arguments_ = process.argv.slice(2), environment = process.env) {
  const execute = parseCleanupArguments(arguments_);
  const config = parseAssetStorageConfig(environment);
  if (config.driver !== 's3')
    throw new Error('Upload cleanup requires S3 storage; local files are not cleanup targets.');
  if (!environment.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const database = createDatabaseClient(environment.DATABASE_URL);
  const storage = new S3AssetStorage(config);
  try {
    const result = await cleanupUploads({
      uploads: new DrizzleAssetUploadRepository(database.db),
      remove: key => storage.remove(key),
      execute,
    });
    process.stdout.write(`Upload cleanup ${result.mode}: ${result.count} intents (batch limit ${result.limit}).\n`);
  } finally {
    storage.close();
    await database.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    // Neither driver nor database errors may expose upstream credentials or signatures.
    process.stderr.write(
      'Upload cleanup failed. Check arguments, S3 configuration and database access using signature-safe diagnostics; retry is safe.\n',
    );
    process.exitCode = 1;
  });
}
