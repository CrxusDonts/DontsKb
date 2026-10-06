import { extractInternalDocumentLinks } from '@dontskb/editor';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { documentLinks, documents } from '../../../db/schema';
import type { DocumentSnapshot } from '../domain/document';
import { toDocument } from './document-mapper';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

export async function replaceDocumentLinks(
  transaction: Transaction,
  snapshot: Pick<DocumentSnapshot, 'id' | 'workspaceId' | 'content'>,
  appOrigin: string | undefined,
  createdAt: Date,
): Promise<void> {
  const links = extractInternalDocumentLinks(snapshot.content, { appOrigin });
  await transaction
    .delete(documentLinks)
    .where(and(eq(documentLinks.sourceDocumentId, snapshot.id), eq(documentLinks.workspaceId, snapshot.workspaceId)));
  if (links.length > 0) {
    await transaction.insert(documentLinks).values(
      links.map(link => ({
        ...link,
        workspaceId: snapshot.workspaceId,
        sourceDocumentId: snapshot.id,
        createdAt,
      })),
    );
  }
}

/** Rebuild derived indexes only. Never changes document revisions, drafts or history. */
export async function rebuildDocumentLinks(db: DatabaseClient, appOrigin: string): Promise<number> {
  let cursor: string | undefined;
  let rebuilt = 0;
  for (;;) {
    const batch = await db
      .select({ id: documents.id, workspaceId: documents.workspaceId })
      .from(documents)
      .where(cursor === undefined ? undefined : gt(documents.id, cursor))
      .orderBy(asc(documents.id))
      .limit(100);
    if (batch.length === 0) return rebuilt;
    for (const item of batch) {
      await db.transaction(async transaction => {
        // Shares the writer's workspace lock. Reread after locking to avoid stale projections.
        await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${item.workspaceId}, 0))`);
        const [row] = await transaction
          .select()
          .from(documents)
          .where(and(eq(documents.id, item.id), eq(documents.workspaceId, item.workspaceId)));
        if (!row) return;
        await replaceDocumentLinks(transaction, toDocument(row).snapshot(), appOrigin, new Date());
        rebuilt += 1;
      });
    }
    cursor = batch.at(-1)!.id;
  }
}
