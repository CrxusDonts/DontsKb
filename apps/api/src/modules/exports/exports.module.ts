import { Module } from '@nestjs/common';

import { AssetsModule } from '../assets/assets.module';
import { AssetService } from '../assets/application/asset-service';
import { IdentityModule } from '../identity/identity.module';
import { resolveAuthOrigin } from '../../platform/configuration/app-origin';
import { DatabaseConnection } from '../../db/database-connection';
import { DatabaseModule } from '../../db/database.module';
import type { WorkspaceExportReader } from './application/workspace-export-port';
import { WorkspaceExportService } from './application/workspace-export-service';
import { DrizzleWorkspaceExportReader } from './infrastructure/drizzle-workspace-export-reader';
import { ExportProblemDetailsFilter } from './interfaces/http/export-problem-details.filter';
import { WorkspaceExportController } from './interfaces/http/workspace-export.controller';

export const WORKSPACE_EXPORT_READER = Symbol('WORKSPACE_EXPORT_READER');

@Module({
  imports: [DatabaseModule, IdentityModule, AssetsModule],
  controllers: [WorkspaceExportController],
  providers: [
    ExportProblemDetailsFilter,
    {
      provide: WORKSPACE_EXPORT_READER,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection): WorkspaceExportReader =>
        new DrizzleWorkspaceExportReader(connection.db),
    },
    {
      provide: WorkspaceExportService,
      inject: [WORKSPACE_EXPORT_READER, AssetService],
      useFactory: (reader: WorkspaceExportReader, assets: AssetService) =>
        new WorkspaceExportService(reader, assets, {
          appOrigin: resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN }),
        }),
    },
  ],
})
export class ExportsModule {}
