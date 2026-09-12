import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { DatabaseConnection } from '../../db/database-connection';
import { DatabaseModule } from '../../db/database.module';
import { AssetService } from './application/asset-service';
import type { AssetRepository } from './domain/asset-repository';
import type { AssetStorage } from './domain/asset-storage';
import { DrizzleAssetRepository } from './infrastructure/drizzle-asset-repository';
import { LocalAssetStorage } from './infrastructure/local-asset-storage';
import { S3AssetStorage } from './infrastructure/s3-asset-storage';
import { parseAssetStorageConfig, type AssetStorageConfig } from './infrastructure/asset-storage-config';
import { DrizzleAssetUploadRepository } from './infrastructure/drizzle-asset-upload-repository';
import type { AssetUploadRepository } from './domain/asset-upload';
import { AssetController } from './interfaces/http/asset.controller';
import { AssetProblemDetailsFilter } from './interfaces/http/asset-problem-details.filter';

export const ASSET_REPOSITORY = Symbol('ASSET_REPOSITORY');
export const ASSET_STORAGE = Symbol('ASSET_STORAGE');
export const ASSET_UPLOAD_REPOSITORY = Symbol('ASSET_UPLOAD_REPOSITORY');
export const ASSET_STORAGE_CONFIG = Symbol('ASSET_STORAGE_CONFIG');

@Module({
  imports: [DatabaseModule, IdentityModule],
  controllers: [AssetController],
  providers: [
    AssetProblemDetailsFilter,
    { provide: ASSET_STORAGE_CONFIG, useFactory: () => parseAssetStorageConfig(process.env) },
    {
      provide: ASSET_UPLOAD_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) => new DrizzleAssetUploadRepository(connection.db),
    },
    {
      provide: ASSET_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): AssetRepository =>
        new DrizzleAssetRepository(databaseConnection.db),
    },
    {
      provide: ASSET_STORAGE,
      inject: [ASSET_STORAGE_CONFIG],
      useFactory: (config: AssetStorageConfig): AssetStorage =>
        config.driver === 'local' ? new LocalAssetStorage(config.path) : new S3AssetStorage(config),
    },
    {
      provide: AssetService,
      inject: [ASSET_REPOSITORY, ASSET_STORAGE, ASSET_UPLOAD_REPOSITORY, ASSET_STORAGE_CONFIG],
      useFactory: (
        repository: AssetRepository,
        storage: AssetStorage,
        uploads: AssetUploadRepository,
        config: AssetStorageConfig,
      ): AssetService =>
        new AssetService(repository, storage, {
          uploads,
          uploadTtlSeconds: config.uploadTtlSeconds,
          readTtlSeconds: config.readTtlSeconds,
        }),
    },
  ],
  exports: [AssetService],
})
export class AssetsModule {}
