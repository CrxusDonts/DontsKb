import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, asc, desc, eq } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documentLinks, documents } from '../../../db/schema';
import type { Backlink, DocumentLinkRepository } from '../domain/document-link-repository';

export class DrizzleDocumentLinkRepository implements DocumentLinkRepository {
  constructor(private readonly db: DatabaseClient) {}

  async listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]> {
    const rows = await this.db
      .select({
        sourceDocumentId: documentLinks.sourceDocumentId,
        sourceTitle: documents.title,
        sourceBlockId: documentLinks.sourceBlockId,
        targetBlockId: documentLinks.targetBlockId,
      })
      .from(documentLinks)
      .innerJoin(
        documents,
        and(eq(documents.id, documentLinks.sourceDocumentId), eq(documents.workspaceId, documentLinks.workspaceId)),
      )
      .where(
        and(
          eq(documentLinks.workspaceId, workspaceId),
          eq(documentLinks.targetDocumentId, targetDocumentId),
          eq(documents.workspaceId, workspaceId),
          eq(documents.status, 'active'),
        ),
      )
      .orderBy(desc(documents.updatedAt), asc(documents.id));

    return rows.map(row => ({
      ...row,
      sourceDocumentId: row.sourceDocumentId as DocumentId,
    }));
  }
}
