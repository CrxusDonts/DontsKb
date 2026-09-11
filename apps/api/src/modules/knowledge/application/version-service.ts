import type { ActorContext, DocumentId } from '@dontskb/shared';

import type { DocumentSnapshot } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import type { DocumentVersion, DocumentVersionId, DocumentVersionMetadata } from '../domain/document-version';
import type {
  DocumentVersionCursor,
  DocumentVersionPage,
  DocumentVersionRepository,
} from '../domain/document-version-repository';
import { DocumentNotFoundError, DocumentVersionNotFoundError } from './knowledge-errors';
import type { DocumentVersionWritePort } from './document-write-port';

export class VersionService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly versions: DocumentVersionRepository,
    private readonly writer: DocumentVersionWritePort,
  ) {}

  async list(
    actor: ActorContext,
    documentId: DocumentId,
    options: { limit: number; cursor?: DocumentVersionCursor },
  ): Promise<DocumentVersionPage> {
    await this.requireDocument(actor, documentId);
    return this.versions.list(actor.workspaceId, documentId, options);
  }

  async get(actor: ActorContext, documentId: DocumentId, versionId: DocumentVersionId): Promise<DocumentVersion> {
    await this.requireDocument(actor, documentId);
    const version = await this.versions.findVersion(actor.workspaceId, documentId, versionId);
    if (version === null) throw new DocumentVersionNotFoundError(versionId);
    return version;
  }

  async checkpoint(
    actor: ActorContext,
    documentId: DocumentId,
    input: { baseRevision: number; now: Date },
  ): Promise<DocumentVersionMetadata> {
    await this.requireDocument(actor, documentId);
    return this.writer.checkpoint({
      workspaceId: actor.workspaceId,
      documentId,
      actorId: actor.userId,
      baseRevision: input.baseRevision,
      now: input.now,
    });
  }

  async restore(
    actor: ActorContext,
    documentId: DocumentId,
    versionId: DocumentVersionId,
    input: { baseRevision: number; now: Date },
  ): Promise<DocumentSnapshot> {
    await this.requireDocument(actor, documentId);
    return this.writer.restore({
      workspaceId: actor.workspaceId,
      documentId,
      versionId,
      actorId: actor.userId,
      baseRevision: input.baseRevision,
      now: input.now,
    });
  }

  private async requireDocument(actor: ActorContext, documentId: DocumentId): Promise<void> {
    if ((await this.documents.findById(actor.workspaceId, documentId)) === null) {
      throw new DocumentNotFoundError(documentId);
    }
  }
}
