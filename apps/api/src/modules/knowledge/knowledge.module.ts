import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module';
import { DocumentService } from './application/document-service';
import type { DocumentRepository } from './domain/document-repository';
import { DatabaseConnection } from './infrastructure/database-connection';
import { DrizzleDocumentRepository } from './infrastructure/drizzle-document-repository';
import { DocumentController } from './interfaces/http/document.controller';
import { ProblemDetailsFilter } from './interfaces/http/problem-details.filter';
import { DOCUMENT_REPOSITORY } from './knowledge.tokens';

export { ACTOR_CONTEXT, DATABASE_CLIENT, DOCUMENT_REPOSITORY } from './knowledge.tokens';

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
      provide: DocumentService,
      inject: [DOCUMENT_REPOSITORY],
      useFactory: (documents: DocumentRepository) => new DocumentService(documents),
    },
  ],
})
export class KnowledgeModule {}
