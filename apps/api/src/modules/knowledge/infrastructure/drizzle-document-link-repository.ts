import { extractSearchBlocks, parseVersionedDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documentLinks, documents } from '../../../db/schema';
import type { Backlink, DocumentLinkRepository } from '../domain/document-link-repository';

export class DrizzleDocumentLinkRepository implements DocumentLinkRepository {
  constructor(private readonly db: DatabaseClient) {}

  async listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]> {
    return this.db.transaction(
      async tx => {
        const rows = await tx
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

        if (rows.length === 0) return [];
        const sources = await tx
          .select({ id: documents.id, content: documents.content, version: documents.contentSchemaVersion })
          .from(documents)
          .where(
            and(
              eq(documents.workspaceId, workspaceId),
              inArray(documents.id, [...new Set(rows.map(row => row.sourceDocumentId))]),
            ),
          );
        const excerpts = new Map(
          sources.map(source => [
            source.id,
            new Map(
              extractSearchBlocks(parseVersionedDocument(source.content, source.version)).map(block => [
                block.blockId,
                block.text,
              ]),
            ),
          ]),
        );
        return rows.map(row => ({
          ...row,
          sourceDocumentId: row.sourceDocumentId as DocumentId,
          sourceExcerpt: excerpts.get(row.sourceDocumentId)?.get(row.sourceBlockId)?.slice(0, 240) ?? '',
        }));
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
