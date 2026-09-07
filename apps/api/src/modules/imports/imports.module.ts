import { Module } from '@nestjs/common';

import { AssetsModule } from '../assets/assets.module';
import { AssetService } from '../assets/application/asset-service';
import { IdentityModule } from '../identity/identity.module';
import type { DocumentWritePort } from '../knowledge/application/document-write-port';
import type { DocumentRepository } from '../knowledge/domain/document-repository';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT } from '../knowledge/knowledge.tokens';
import { WorkspaceImportService } from './application/workspace-import-service';
import { ImportProblemDetailsFilter } from './interfaces/http/import-problem-details.filter';
import { WorkspaceImportController } from './interfaces/http/workspace-import.controller';

@Module({
  imports: [AssetsModule, IdentityModule, KnowledgeModule],
  controllers: [WorkspaceImportController],
  providers: [
    ImportProblemDetailsFilter,
    {
      provide: WorkspaceImportService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT, AssetService],
      useFactory: (documents: DocumentRepository, writer: DocumentWritePort, assets: AssetService) =>
        new WorkspaceImportService(documents, writer, assets),
    },
  ],
})
export class ImportsModule {}
