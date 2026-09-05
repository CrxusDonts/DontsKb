import { and, eq } from 'drizzle-orm';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { DatabaseClient } from '../../../db/client';
import { documents } from '../../../db/schema';
import { Document, RevisionConflictError } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { toDocument, toNewDocumentRow } from './document-mapper';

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
      .sort((left, right) => {
        const leftSortOrder = left.snapshot().sortOrder;
        const rightSortOrder = right.snapshot().sortOrder;
        if (leftSortOrder < rightSortOrder) {
          return -1;
        }
        if (leftSortOrder > rightSortOrder) {
          return 1;
        }
        return 0;
      });
  }

  async save(document: Document, expectedRevision: number | null): Promise<void> {
    const snapshot = document.snapshot();

    if (expectedRevision === null) {
      await this.db.insert(documents).values(toNewDocumentRow(snapshot));
      return;
    }

    const [updated] = await this.db
      .update(documents)
      .set({
        title: snapshot.title,
        parentId: snapshot.parentId,
        sortOrder: snapshot.sortOrder,
        content: snapshot.content,
        contentSchemaVersion: snapshot.contentSchemaVersion,
        revision: snapshot.revision,
        status: snapshot.status,
        updatedAt: snapshot.updatedAt,
      })
      .where(and(
        eq(documents.id, snapshot.id),
        eq(documents.workspaceId, snapshot.workspaceId),
        eq(documents.revision, expectedRevision),
      ))
      .returning({ revision: documents.revision });

    if (updated === undefined) {
      const current = await this.findById(snapshot.workspaceId, snapshot.id);
      throw new RevisionConflictError(expectedRevision, current?.snapshot().revision ?? expectedRevision);
    }
  }
}
