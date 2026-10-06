import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../db/database.module';
import { DatabaseConnection } from '../../db/database-connection';
import { resolveAuthOrigin } from '../../platform/configuration/app-origin';
import { IdentityModule } from '../identity/identity.module';
import { BacklinkService } from './application/backlink-service';
import type { DocumentChangesPort } from './application/document-changes-port';
import { DocumentChangesService } from './application/document-changes-service';
import { DocumentContentService } from './application/document-content-service';
import { DocumentService } from './application/document-service';
import type { DocumentVersionWritePort, DocumentWritePort } from './application/document-write-port';
import { NavigationService } from './application/navigation-service';
import { TagService } from './application/tag-service';
import { VersionService } from './application/version-service';
import type { DocumentLinkRepository } from './domain/document-link-repository';
import type { DocumentRepository } from './domain/document-repository';
import type { DocumentVersionRepository } from './domain/document-version-repository';
import type { TagRepository } from './domain/tag-repository';
import { DrizzleDocumentLinkRepository } from './infrastructure/drizzle-document-link-repository';
import { DrizzleDocumentRepository } from './infrastructure/drizzle-document-repository';
import { DrizzleDocumentVersionRepository } from './infrastructure/drizzle-document-version-repository';
import { DrizzleDocumentWriteAdapter } from './infrastructure/drizzle-document-write-adapter';
import { DrizzleNavigationRepository } from './infrastructure/drizzle-navigation-repository';
import { DrizzleTagRepository } from './infrastructure/drizzle-tag-repository';
import { DocumentController } from './interfaces/http/document.controller';
import { DocumentChangesController } from './interfaces/http/document-changes.controller';
import { DocumentChangesFilter } from './interfaces/http/document-changes.filter';
import { DocumentContentController } from './interfaces/http/document-content.controller';
import { NavigationController } from './interfaces/http/navigation.controller';
import { ProblemDetailsFilter } from './interfaces/http/problem-details.filter';
import { TagController } from './interfaces/http/tag.controller';
import { VersionController } from './interfaces/http/version.controller';
import {
  DOCUMENT_CHANGES_PORT,
  DOCUMENT_LINK_REPOSITORY,
  DOCUMENT_REPOSITORY,
  DOCUMENT_VERSION_REPOSITORY,
  DOCUMENT_WRITE_PORT,
  TAG_REPOSITORY,
} from './knowledge.tokens';

export {
  DOCUMENT_CHANGES_PORT,
  DOCUMENT_LINK_REPOSITORY,
  DOCUMENT_REPOSITORY,
  DOCUMENT_VERSION_REPOSITORY,
  DOCUMENT_WRITE_PORT,
  TAG_REPOSITORY,
} from './knowledge.tokens';

@Module({
  imports: [DatabaseModule, IdentityModule],
  controllers: [
    NavigationController,
    DocumentChangesController,
    DocumentContentController,
    DocumentController,
    TagController,
    VersionController,
  ],
  providers: [
    ProblemDetailsFilter,
    DocumentChangesFilter,
    { provide: DOCUMENT_CHANGES_PORT, useExisting: DOCUMENT_WRITE_PORT },
    {
      provide: DocumentChangesService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_CHANGES_PORT],
      useFactory: (documents: DocumentRepository, writer: DocumentChangesPort) =>
        new DocumentChangesService(documents, writer),
    },
    {
      provide: NavigationService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new NavigationService(new DrizzleNavigationRepository(connection.db)),
    },
    {
      provide: DOCUMENT_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentRepository =>
        new DrizzleDocumentRepository(databaseConnection.db),
    },
    {
      provide: DOCUMENT_WRITE_PORT,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentWritePort =>
        new DrizzleDocumentWriteAdapter(
          databaseConnection.db,
          resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN }),
        ),
    },
    {
      provide: DOCUMENT_LINK_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentLinkRepository =>
        new DrizzleDocumentLinkRepository(databaseConnection.db),
    },
    {
      provide: DOCUMENT_VERSION_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): DocumentVersionRepository =>
        new DrizzleDocumentVersionRepository(databaseConnection.db),
    },
    {
      provide: TAG_REPOSITORY,
      inject: [DatabaseConnection],
      useFactory: (databaseConnection: DatabaseConnection): TagRepository =>
        new DrizzleTagRepository(databaseConnection.db),
    },
    {
      provide: DocumentService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_WRITE_PORT],
      useFactory: (documents: DocumentRepository, writer: DocumentWritePort) => new DocumentService(documents, writer),
    },
    {
      provide: DocumentContentService,
      inject: [DOCUMENT_REPOSITORY],
      useFactory: (documents: DocumentRepository) => new DocumentContentService(documents),
    },
    {
      provide: BacklinkService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_LINK_REPOSITORY],
      useFactory: (documents: DocumentRepository, links: DocumentLinkRepository) =>
        new BacklinkService(documents, links),
    },
    {
      provide: VersionService,
      inject: [DOCUMENT_REPOSITORY, DOCUMENT_VERSION_REPOSITORY, DOCUMENT_WRITE_PORT],
      useFactory: (
        documents: DocumentRepository,
        versions: DocumentVersionRepository,
        writer: DocumentVersionWritePort,
      ) => new VersionService(documents, versions, writer),
    },
    {
      provide: TagService,
      inject: [TAG_REPOSITORY],
      useFactory: (tags: TagRepository) => new TagService(tags),
    },
  ],
  exports: [
    TagService,
    BacklinkService,
    DOCUMENT_REPOSITORY,
    DOCUMENT_WRITE_PORT,
    DocumentService,
    DocumentContentService,
    DocumentChangesService,
    VersionService,
  ],
})
export class KnowledgeModule {}
