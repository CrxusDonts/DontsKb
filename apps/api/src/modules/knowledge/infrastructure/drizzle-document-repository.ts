import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documents } from '../../../db/schema';
import type { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { toDocument } from './document-mapper';
import { documentPreviewSelection } from './document-preview-selection';
import { documentTreeColumns, toDocumentTree } from './document-tree-mapper';

export class DrizzleDocumentRepository implements DocumentRepository {
  constructor(private readonly db: Pick<DatabaseClient, 'select'>) {}

  async listTree(workspaceId: WorkspaceId, includeTrashed = false) {
    const rows = await this.db
      .select({ ...documentTreeColumns, previewText: documentPreviewSelection })
      .from(documents)
      .where(and(eq(documents.workspaceId, workspaceId), includeTrashed ? undefined : eq(documents.status, 'active')));
    return rows.map(row => ({ ...toDocumentTree(row), previewText: row.previewText }));
  }

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    const [documentRow] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.workspaceId, workspaceId), eq(documents.status, 'active')));

    return documentRow === undefined ? null : toDocument(documentRow);
  }

  async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    const documentRows = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.workspaceId, workspaceId), eq(documents.status, 'active')));

    return documentRows
      .map(toDocument)
      .sort((left, right) => (left.snapshot().sortOrder < right.snapshot().sortOrder ? -1 : 1));
  }

  async listTrashed(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    const documentRows = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.workspaceId, workspaceId), eq(documents.status, 'trashed')));

    return documentRows.map(toDocument).sort((left, right) => {
      const leftSnapshot = left.snapshot();
      const rightSnapshot = right.snapshot();
      const deletedDifference = (rightSnapshot.trashedAt?.getTime() ?? 0) - (leftSnapshot.trashedAt?.getTime() ?? 0);
      if (deletedDifference !== 0) return deletedDifference;
      if (leftSnapshot.sortOrder !== rightSnapshot.sortOrder)
        return leftSnapshot.sortOrder < rightSnapshot.sortOrder ? -1 : 1;
      return leftSnapshot.id < rightSnapshot.id ? -1 : leftSnapshot.id > rightSnapshot.id ? 1 : 0;
    });
  }
}
