import { extractAssetReferences, parseVersionedDocument } from '@dontskb/editor';
import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  documentChangeAssetReferences,
  documentChanges,
  documents,
  documentVersionAssetReferences,
  documentVersions,
} from '../../../db/schema';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
type Content = { content: unknown; contentSchemaVersion: number };

function assetIds(snapshot: Content): string[] {
  return [
    ...new Set(
      extractAssetReferences(parseVersionedDocument(snapshot.content, snapshot.contentSchemaVersion)).map(
        ref => ref.assetId,
      ),
    ),
  ];
}

/** Caller has already replaced current-document references in this transaction under the workspace lock. */
export async function markDocumentAssetReferencesProjected(
  tx: Transaction,
  document: { id: string; workspaceId: string },
): Promise<void> {
  await tx
    .update(documents)
    .set({ assetReferencesProjected: true })
    .where(and(eq(documents.id, document.id), eq(documents.workspaceId, document.workspaceId)));
}

/** Call immediately after inserting the immutable version in the same transaction. */
export async function persistVersionAssetReferences(
  tx: Transaction,
  snapshot: Content & { id: string; workspaceId: string },
): Promise<void> {
  const ids = assetIds(snapshot);
  if (ids.length)
    await tx
      .insert(documentVersionAssetReferences)
      .values(ids.map(assetId => ({ workspaceId: snapshot.workspaceId, versionId: snapshot.id, assetId })));
  await tx
    .update(documentVersions)
    .set({ assetReferencesProjected: true })
    .where(and(eq(documentVersions.id, snapshot.id), eq(documentVersions.workspaceId, snapshot.workspaceId)));
}

/** Receipts use their existing compound primary key; no new public receipt identifier is needed. */
export async function persistChangeAssetReferences(
  tx: Transaction,
  receipt: {
    workspaceId: string;
    documentId: string;
    actorId: string;
    idempotencyKey: string;
    document: Content;
  },
): Promise<void> {
  const { document, ...key } = receipt;
  const ids = assetIds(document);
  if (ids.length) await tx.insert(documentChangeAssetReferences).values(ids.map(assetId => ({ ...key, assetId })));
  await tx
    .update(documentChanges)
    .set({ assetReferencesProjected: true })
    .where(
      and(
        eq(documentChanges.workspaceId, receipt.workspaceId),
        eq(documentChanges.documentId, receipt.documentId),
        eq(documentChanges.actorId, receipt.actorId),
        eq(documentChanges.idempotencyKey, receipt.idempotencyKey),
      ),
    );
}
