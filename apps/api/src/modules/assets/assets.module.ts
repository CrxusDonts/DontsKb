import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { DatabaseConnection } from '../knowledge/infrastructure/database-connection';
import { AssetService } from './application/asset-service';
import type { AssetRepository } from './domain/asset-repository';
import type { AssetStorage } from './domain/asset-storage';
import { DrizzleAssetRepository } from './infrastructure/drizzle-asset-repository';
import { LocalAssetStorage } from './infrastructure/local-asset-storage';
import { AssetController } from './interfaces/http/asset.controller';
import { AssetProblemDetailsFilter } from './interfaces/http/asset-problem-details.filter';

export const ASSET_REPOSITORY = Symbol('ASSET_REPOSITORY');
export const ASSET_STORAGE = Symbol('ASSET_STORAGE');

@Module({
  imports: [IdentityModule],
  controllers: [AssetController],
  providers: [
    AssetProblemDetailsFilter,
    {
      provide: ASSET_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): AssetRepository => new DrizzleAssetRepository(databaseConnection.db),
    },
    {
      provide: ASSET_STORAGE,
      useFactory: (): AssetStorage => new LocalAssetStorage(process.env.ASSET_STORAGE_PATH ?? './data/assets'),
    },
    {
      provide: AssetService,
      inject: [ASSET_REPOSITORY, ASSET_STORAGE],
      useFactory: (repository: AssetRepository, storage: AssetStorage): AssetService => new AssetService(repository, storage),
    },
  ],
  exports: [AssetService],
})
export class AssetsModule {}
