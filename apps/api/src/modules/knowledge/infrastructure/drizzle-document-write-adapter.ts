import {
  extractAssetReferences,
  extractInternalDocumentLinks,
  extractSearchBlocks,
  migrateEditorDocument,
  parseVersionedDocument,
  requireSupportedContentSchemaVersion,
} from '@dontskb/editor';
import type { UserId, WorkspaceId } from '@dontskb/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import type { DatabaseClient } from '../../../db/client';
import { assets, documentAssetReferences, documentLinks, documentSearch, documentTags, documentVersions, documents, tags } from '../../../db/schema';
import { AssetNotFoundError } from '../../assets/domain/asset';
import { DocumentNotFoundError, DocumentVersionNotFoundError, TooManyDocumentTagsError } from '../application/knowledge-errors';
import type { DocumentTreeMutation, DocumentTreeMutationOptions, DocumentVersionWritePort, DocumentWrite, DocumentWritePort } from '../application/document-write-port';
import { maxDocumentTags, normalizeTagName } from '../application/tag-service';
import { Document, RevisionConflictError, type DocumentSnapshot } from '../domain/document';
import { createDocumentVersion, DocumentVersion, hasSameVersionContent, type DocumentVersionMetadata, type DocumentVersionReason, type DocumentVersionSnapshot, type DocumentVersionSource } from '../domain/document-version';
import { toDocument, toNewDocumentRow } from './document-mapper';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

async function lockWorkspaceTree(transaction: Transaction, workspaceId: WorkspaceId): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`);
}

const intervalMilliseconds = 5 * 60 * 1_000;

function toVersionSnapshot(row: typeof documentVersions.$inferSelect): DocumentVersionSnapshot {
  const contentSchemaVersion = requireSupportedContentSchemaVersion(row.contentSchemaVersion);
  return {
    ...row,
    id: row.id as never,
    documentId: row.documentId as never,
    workspaceId: row.workspaceId as never,
    actorId: row.actorId as never,
    content: parseVersionedDocument(row.content, contentSchemaVersion),
    contentSchemaVersion,
    source: row.source as DocumentVersionSource,
    reason: row.reason as DocumentVersionReason,
  };
}

export class DrizzleDocumentWriteAdapter implements DocumentWritePort, DocumentVersionWritePort {
  constructor(private readonly db: DatabaseClient) {}

  async persist(input: DocumentWrite): Promise<void> {
    await this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, input.document.snapshot().workspaceId);
      await this.persistInTransaction(transaction, input);
    });
  }

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation, options?: DocumentTreeMutationOptions) {
    return this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, workspaceId);
      const current = await transaction.select().from(documents).where(and(
        eq(documents.workspaceId, workspaceId),
        options?.includeTrashed === true ? undefined : eq(documents.status, 'active'),
      ));
      const change = mutation(current.map((row) => toDocument(row).snapshot()));
      for (const write of change.writes) {
        await this.persistInTransaction(transaction, write);
      }
      return change.document;
    });
  }

  async checkpoint(input: Parameters<DocumentVersionWritePort['checkpoint']>[0]): Promise<DocumentVersionMetadata> {
    return this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, input.workspaceId);
      const current = await this.requireCurrentDocument(transaction, input.workspaceId, input.documentId);
      if (current.revision !== input.baseRevision) {
        throw new RevisionConflictError(input.baseRevision, current.revision);
      }
      const latest = await this.latestVersion(transaction, input.workspaceId, input.documentId);
      if (latest !== undefined && hasSameVersionContent(latest, current)) {
        return DocumentVersion.hydrate(latest).metadata();
      }
      return this.insertVersion(transaction, current, input.actorId, 'web', 'checkpoint', input.now);
    });
  }

  async restore(input: Parameters<DocumentVersionWritePort['restore']>[0]): Promise<DocumentSnapshot> {
    return this.db.transaction(async (transaction) => {
      await lockWorkspaceTree(transaction, input.workspaceId);
      const current = await this.requireCurrentDocument(transaction, input.workspaceId, input.documentId);
      if (current.revision !== input.baseRevision) {
        throw new RevisionConflictError(input.baseRevision, current.revision);
      }
      const [selectedRow] = await transaction.select().from(documentVersions).where(and(
        eq(documentVersions.workspaceId, input.workspaceId),
        eq(documentVersions.documentId, input.documentId),
        eq(documentVersions.id, input.versionId),
      ));
      if (selectedRow === undefined) throw new DocumentVersionNotFoundError(input.versionId);
      const selected = toVersionSnapshot(selectedRow);
      const migrated = migrateEditorDocument(selected.content, selected.contentSchemaVersion);

      await this.insertVersion(transaction, current, input.actorId, 'web', 'before-restore', input.now);
      const restored = Document.hydrate(current);
      restored.restore({
        title: selected.title,
        content: migrated.content,
        contentSchemaVersion: migrated.contentSchemaVersion,
        baseRevision: input.baseRevision,
        now: input.now,
      });
      const restoredSnapshot = restored.snapshot();
      await this.persistInTransaction(transaction, {
        document: restored,
        expectedRevision: input.baseRevision,
        links: extractInternalDocumentLinks(restoredSnapshot.content),
        assetReferences: extractAssetReferences(restoredSnapshot.content),
        searchBlocks: extractSearchBlocks(restoredSnapshot.content),
      });
      await this.insertVersion(transaction, restoredSnapshot, input.actorId, 'web', 'restore', input.now);
      return restoredSnapshot;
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
          trashedAt: snapshot.trashedAt,
          trashBatchId: snapshot.trashBatchId,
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

    const assetReferences = input.assetReferences ?? [];
    const referencedAssetIds = [...new Set(assetReferences.map(({ assetId }) => assetId))];
    if (referencedAssetIds.length > 0) {
      const visibleAssets = await transaction
        .select({ id: assets.id })
        .from(assets)
        .where(and(
          eq(assets.workspaceId, snapshot.workspaceId),
          eq(assets.status, 'active'),
          inArray(assets.id, referencedAssetIds),
        ));
      const visibleAssetIds = new Set(visibleAssets.map(({ id }) => id));
      const missingAssetId = referencedAssetIds.find((assetId) => !visibleAssetIds.has(assetId));
      if (missingAssetId !== undefined) throw new AssetNotFoundError(missingAssetId);
    }

    await transaction
      .delete(documentAssetReferences)
      .where(and(
        eq(documentAssetReferences.documentId, snapshot.id),
        eq(documentAssetReferences.workspaceId, snapshot.workspaceId),
      ));

    if (assetReferences.length > 0) {
      await transaction.insert(documentAssetReferences).values(assetReferences.map((reference) => ({
        workspaceId: snapshot.workspaceId,
        documentId: snapshot.id,
        blockId: reference.blockId,
        assetId: reference.assetId,
        createdAt,
      })));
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

    if (input.tags !== undefined) {
      const normalizedByName = new Map<string, ReturnType<typeof normalizeTagName>>();
      for (const rawName of input.tags) {
        const normalized = normalizeTagName(rawName);
        if (!normalizedByName.has(normalized.normalizedName)) normalizedByName.set(normalized.normalizedName, normalized);
      }
      if (normalizedByName.size > maxDocumentTags) throw new TooManyDocumentTagsError(maxDocumentTags);
      const normalizedTags = [...normalizedByName.values()];
      if (normalizedTags.length > 0) {
        await transaction.insert(tags).values(normalizedTags.map((tag) => ({
          workspaceId: snapshot.workspaceId,
          name: tag.name,
          normalizedName: tag.normalizedName,
          createdAt,
        }))).onConflictDoNothing({ target: [tags.workspaceId, tags.normalizedName] });
      }
      const selectedTags = normalizedTags.length === 0 ? [] : await transaction.select({ id: tags.id }).from(tags).where(and(
        eq(tags.workspaceId, snapshot.workspaceId),
        inArray(tags.normalizedName, normalizedTags.map((tag) => tag.normalizedName)),
      ));
      await transaction.delete(documentTags).where(eq(documentTags.documentId, snapshot.id));
      if (selectedTags.length > 0) {
        await transaction.insert(documentTags).values(selectedTags.map((tag) => ({ documentId: snapshot.id, tagId: tag.id })));
      }
    }

    if (input.history !== undefined) {
      const latest = await this.latestVersion(transaction, snapshot.workspaceId, snapshot.id);
      const shouldCreate = input.history.reason === 'initial'
        || (
          (latest === undefined || input.history.now.getTime() - latest.createdAt.getTime() >= intervalMilliseconds)
          && (latest === undefined || !hasSameVersionContent(latest, snapshot))
        );
      if (shouldCreate) {
        await this.insertVersion(
          transaction,
          snapshot,
          input.history.actorId,
          input.history.source,
          input.history.reason,
          input.history.now,
        );
      }
    }
  }

  private async requireCurrentDocument(
    transaction: Transaction,
    workspaceId: WorkspaceId,
    documentId: string,
  ): Promise<DocumentSnapshot> {
    const [row] = await transaction.select().from(documents).where(and(
      eq(documents.workspaceId, workspaceId),
      eq(documents.id, documentId),
      eq(documents.status, 'active'),
    ));
    if (row === undefined) throw new DocumentNotFoundError(documentId);
    return toDocument(row).snapshot();
  }

  private async latestVersion(
    transaction: Transaction,
    workspaceId: WorkspaceId,
    documentId: string,
  ): Promise<DocumentVersionSnapshot | undefined> {
    const [row] = await transaction.select().from(documentVersions).where(and(
      eq(documentVersions.workspaceId, workspaceId),
      eq(documentVersions.documentId, documentId),
    )).orderBy(
      desc(documentVersions.revision),
      desc(documentVersions.createdAt),
      desc(documentVersions.id),
    ).limit(1);
    return row === undefined ? undefined : toVersionSnapshot(row);
  }

  private async insertVersion(
    transaction: Transaction,
    document: DocumentSnapshot,
    actorId: UserId,
    source: DocumentVersionSource,
    reason: DocumentVersionReason,
    createdAt: Date,
  ): Promise<DocumentVersionMetadata> {
    const version = createDocumentVersion({
      id: randomUUID(),
      document,
      actorId,
      source,
      reason,
      summary: document.title,
      createdAt,
    });
    const snapshot = version.snapshot();
    await transaction.insert(documentVersions).values(snapshot);
    return version.metadata();
  }
}
