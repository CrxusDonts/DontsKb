import { and, eq } from 'drizzle-orm';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { DatabaseClient } from '../../../db/client';
import { documents } from '../../../db/schema';
import type { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { toDocument } from './document-mapper';

export class DrizzleDocumentRepository implements DocumentRepository {
  constructor(private readonly db: DatabaseClient) {}

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    const [documentRow] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.workspaceId, workspaceId)));

    return documentRow === undefined ? null : toDocument(documentRow);
  }

  async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    const documentRows = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.workspaceId, workspaceId), eq(documents.status, 'active')));

    return documentRows
      .map(toDocument)
      .sort((left, right) => left.snapshot().sortOrder < right.snapshot().sortOrder ? -1 : 1);
  }
}
