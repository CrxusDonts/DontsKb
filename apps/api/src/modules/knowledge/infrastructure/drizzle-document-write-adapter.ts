import { and, eq } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documentLinks, documentSearch, documents } from '../../../db/schema';
import type { DocumentWritePort } from '../application/document-write-port';
import { RevisionConflictError } from '../domain/document';
import { toNewDocumentRow } from './document-mapper';

export class DrizzleDocumentWriteAdapter implements DocumentWritePort {
  constructor(private readonly db: DatabaseClient) {}

  async persist(input: Parameters<DocumentWritePort['persist']>[0]): Promise<void> {
    const snapshot = input.document.snapshot();
    const createdAt = new Date();

    await this.db.transaction(async (transaction) => {
      if (input.expectedRevision === null) {
        await transaction.insert(documents).values(toNewDocumentRow(snapshot));
      } else {
        const [updated] = await transaction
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
            eq(documents.revision, input.expectedRevision),
          ))
          .returning({ revision: documents.revision });

        if (updated === undefined) {
          const [current] = await transaction
            .select({ revision: documents.revision })
            .from(documents)
            .where(and(
              eq(documents.id, snapshot.id),
              eq(documents.workspaceId, snapshot.workspaceId),
            ));
          throw new RevisionConflictError(input.expectedRevision, current?.revision ?? input.expectedRevision);
        }
      }

      await transaction
        .delete(documentLinks)
        .where(and(
          eq(documentLinks.sourceDocumentId, snapshot.id),
          eq(documentLinks.workspaceId, snapshot.workspaceId),
        ));

      if (input.links.length > 0) {
        await transaction.insert(documentLinks).values(input.links.map((link) => ({
          workspaceId: snapshot.workspaceId,
          sourceDocumentId: snapshot.id,
          sourceBlockId: link.sourceBlockId,
          targetDocumentId: link.targetDocumentId,
          targetBlockId: link.targetBlockId,
          createdAt,
        })));
      }

      await transaction
        .insert(documentSearch)
        .values({
          documentId: snapshot.id,
          workspaceId: snapshot.workspaceId,
          title: snapshot.title,
          bodyText: input.searchBlocks.map((block) => block.text).join('\n'),
          blocks: input.searchBlocks,
          updatedAt: snapshot.updatedAt,
        })
        .onConflictDoUpdate({
          target: documentSearch.documentId,
          set: {
            workspaceId: snapshot.workspaceId,
            title: snapshot.title,
            bodyText: input.searchBlocks.map((block) => block.text).join('\n'),
            blocks: input.searchBlocks,
            updatedAt: snapshot.updatedAt,
          },
        });
    });
  }
}
