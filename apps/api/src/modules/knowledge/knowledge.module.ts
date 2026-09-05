import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { BacklinkService } from './application/backlink-service';
import { DocumentService } from './application/document-service';
import type { DocumentWritePort } from './application/document-write-port';
import type { DocumentLinkRepository } from './domain/document-link-repository';
import type { DocumentRepository } from './domain/document-repository';
import { DatabaseConnection } from './infrastructure/database-connection';
import { DrizzleDocumentLinkRepository } from './infrastructure/drizzle-document-link-repository';
import { DrizzleDocumentRepository } from './infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from './infrastructure/drizzle-document-write-adapter';
import { DocumentController } from './interfaces/http/document.controller';
import { ProblemDetailsFilter } from './interfaces/http/problem-details.filter';
import { DOCUMENT_LINK_REPOSITORY, DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT } from './knowledge.tokens';

export { ACTOR_CONTEXT, DATABASE_CLIENT, DOCUMENT_LINK_REPOSITORY, DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT } from './knowledge.tokens';

@Module({
  imports: [IdentityModule],
  controllers: [DocumentController],
  providers: [
    ProblemDetailsFilter,
    {
      provide: DOCUMENT_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentRepository => new DrizzleDocumentRepository(databaseConnection.db),
    },
    {
      provide: DOCUMENT_WRITE_PORT,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentWritePort => new DrizzleDocumentWriteAdapter(databaseConnection.db),
    },
    {
      provide: DOCUMENT_LINK_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentLinkRepository => new DrizzleDocumentLinkRepository(databaseConnection.db),
    },
    {
      provide: DocumentService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT],
      useFactory: (documents: DocumentRepository, writer: DocumentWritePort) => new DocumentService(documents, writer),
    },
    {
      provide: BacklinkService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_LINK_REPOSITORY],
      useFactory: (documents: DocumentRepository, links: DocumentLinkRepository) => new BacklinkService(documents, links),
    },
  ],
})
export class KnowledgeModule {}
