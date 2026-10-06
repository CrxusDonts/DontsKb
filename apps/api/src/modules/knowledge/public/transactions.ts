import type { WorkspaceId } from '@dontskb/shared';
/** Explicit composition boundary for workflows sharing the caller's PostgreSQL transaction.
 * Callers acquire the workspace advisory lock before direct persist operations.
 * Content validation, projections and history remain owned by knowledge.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { documents } from '../../../db/schema';
import { resolveAuthOrigin } from '../../../platform/configuration/app-origin';
import { DocumentService } from '../application/document-service';
import type { DocumentTreeWrite, DocumentWrite } from '../application/document-write-port';
import { documentTreeColumns, toDocumentTree } from '../infrastructure/document-tree-mapper';
import { DrizzleDocumentRepository } from '../infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../infrastructure/drizzle-document-write-adapter';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
export function knowledgeTransaction(transaction: Transaction) {
  const writer = new DrizzleDocumentWriteAdapter(
    transaction,
    resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN }),
  );
  return {
    documents: new DocumentService(new DrizzleDocumentRepository(transaction), writer),
    persist: (input: DocumentWrite) => writer.persistInTransaction(transaction, input),
    persistTree: (input: DocumentTreeWrite) => writer.persistTreeInTransaction(transaction, input),
    async siblings(workspaceId: WorkspaceId, parentId: string | null) {
      const rows = await transaction
        .select(documentTreeColumns)
        .from(documents)
        .where(
          and(
            eq(documents.workspaceId, workspaceId),
            eq(documents.status, 'active'),
            parentId === null ? isNull(documents.parentId) : eq(documents.parentId, parentId),
          ),
        );
      return rows.map(toDocumentTree);
    },
  };
}

/** Read-only snapshot seam; caller holds the workspace lock and checks the exact revision. */
export async function publicationDocument(transaction: Transaction, workspaceId: string, documentId: string) {
  const [source] = await transaction
    .select({
      id: documents.id,
      title: documents.title,
      content: documents.content,
      contentSchemaVersion: documents.contentSchemaVersion,
      revision: documents.revision,
      status: documents.status,
    })
    .from(documents)
    .where(and(eq(documents.workspaceId, workspaceId), eq(documents.id, documentId)))
    .limit(1);
  if (!source) return null;
  return { ...source, status: source.status as 'active' | 'trashed' };
}
