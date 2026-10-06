import { extractSearchBlocks, parseVersionedDocument } from '@dontskb/editor';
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
        sourceContent: documents.content,
        contentSchemaVersion: documents.contentSchemaVersion,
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

    const excerpts = new Map<string, Map<string, string>>();
    return rows.map(({ sourceContent, contentSchemaVersion, ...row }) => {
      let blocks = excerpts.get(row.sourceDocumentId);
      if (!blocks) {
        blocks = new Map(
          extractSearchBlocks(parseVersionedDocument(sourceContent, contentSchemaVersion)).map(block => [
            block.blockId,
            block.text,
          ]),
        );
        excerpts.set(row.sourceDocumentId, blocks);
      }
      return {
        ...row,
        sourceDocumentId: row.sourceDocumentId as DocumentId,
        sourceExcerpt: blocks.get(row.sourceBlockId)?.slice(0, 240) ?? '',
      };
    });
  }
}
