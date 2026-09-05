import type { WorkspaceId } from '@dontskb/shared';
import { and, eq, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documentLinks, documentSearch, documents } from '../../../db/schema';
import type { DocumentTreeMutation, DocumentWrite, DocumentWritePort } from '../application/document-write-port';
import { RevisionConflictError } from '../domain/document';
import { toDocument, toNewDocumentRow } from './document-mapper';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

async function lockWorkspaceTree(transaction: Transaction, workspaceId: WorkspaceId): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`);
}

export class DrizzleDocumentWriteAdapter implements DocumentWritePort {
  constructor(private readonly db: DatabaseClient) {}

  async persist(input: DocumentWrite): Promise<void> {
    await this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, input.document.snapshot().workspaceId);
      await this.persistInTransaction(transaction, input);
    });
  }

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation) {
    return this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, workspaceId);
      const current = await transaction.select().from(documents).where(and(
        eq(documents.workspaceId, workspaceId),
        eq(documents.status, 'active'),
      ));
      const change = mutation(current.map((row) => toDocument(row).snapshot()));
      for (const write of change.writes) {
        await this.persistInTransaction(transaction, write);
      }
      return change.document;
    });
  }

  private async persistInTransaction(transaction: Transaction, input: DocumentWrite): Promise<void> {
    const snapshot = input.document.snapshot();
    const createdAt = new Date();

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
  }
}
