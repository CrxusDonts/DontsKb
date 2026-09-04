import type { ActorContext } from '@dontskb/shared';
import { Module } from '@nestjs/common';

import { createDatabaseClient } from '../../db/client';
import { DocumentService } from './application/document-service';
import type { DocumentRepository } from './domain/document-repository';
import { DrizzleDocumentRepository } from './infrastructure/drizzle-document-repository';
import { DocumentController } from './interfaces/http/document.controller';
import { ProblemDetailsFilter } from './interfaces/http/problem-details.filter';
import { ACTOR_CONTEXT, DATABASE_CLIENT, DOCUMENT_REPOSITORY } from './knowledge.tokens';

export { ACTOR_CONTEXT, DOCUMENT_REPOSITORY } from './knowledge.tokens';

const defaultActor: ActorContext = {
  userId: '00000000-0000-4000-8000-000000000001' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
};

@Module({
  controllers: [DocumentController],
  providers: [
    ProblemDetailsFilter,
    {
      provide: DATABASE_CLIENT,
      useFactory: () => createDatabaseClient(process.env.DATABASE_URL ?? 'postgres://localhost/dontskb').db,
    },
    {
      provide: DOCUMENT_REPOSITORY,
      inject: [DATABASE_CLIENT],
      useFactory: (databaseClient): DocumentRepository => new DrizzleDocumentRepository(databaseClient),
    },
    {
      provide: DocumentService,
      inject: [DOCUMENT_REPOSITORY],
      useFactory: (documents: DocumentRepository) => new DocumentService(documents),
    },
    {
      provide: ACTOR_CONTEXT,
      useValue: defaultActor,
    },
  ],
})
export class KnowledgeModule {}
