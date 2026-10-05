import {
  markDocumentAssetReferencesProjected,
  persistVersionAssetReferences,
  persistChangeAssetReferences,
} from './snapshot-asset-references';
import { createHash, randomUUID } from 'node:crypto';
import {
  applyContentOperations,
  extractAssetReferences,
  extractInternalDocumentLinks,
  extractSearchBlocks,
  migrateEditorDocument,
  parseVersionedDocument,
  requireSupportedContentSchemaVersion,
  summarizeContentChanges,
  type EditorDocument,
  type EditorBlock,
} from '@dontskb/editor';
import type { UserId, WorkspaceId } from '@dontskb/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import {
  assets,
  documentAssetReferences,
  documentChanges,
  documentCreationOperations,
  documentLinks,
  documentSearch,
  documents,
  documentTags,
  documentVersions,
  tags,
} from '../../../db/schema';
import { AssetNotFoundError } from '../../assets/domain/asset';
import { ContentProtocolError } from '../application/content-protocol-errors';
import { IdempotencyConflictError } from '../application/document-changes-errors';
import type { DocumentChangeResult, DocumentChangesPort } from '../application/document-changes-port';
import type {
  DocumentTreeMutation,
  DocumentTreeMutationOptions,
  DocumentTreeWrite,
  DocumentVersionWritePort,
  DocumentWrite,
  DocumentWritePort,
} from '../application/document-write-port';
import {
  DocumentNotFoundError,
  DocumentVersionNotFoundError,
  TooManyDocumentTagsError,
} from '../application/knowledge-errors';
import { maxDocumentTags, normalizeTagName } from '../application/tag-service';
import { Document, type DocumentSnapshot, RevisionConflictError } from '../domain/document';
import {
  createDocumentVersion,
  DocumentVersion,
  type DocumentVersionMetadata,
  type DocumentVersionReason,
  type DocumentVersionSnapshot,
  type DocumentVersionSource,
  hasSameVersionContent,
} from '../domain/document-version';
import { documentTreeColumns, toDocumentTree } from './document-tree-mapper';
import { toDocument, toNewDocumentRow } from './document-mapper';

type HtmlAssetMetadata = Pick<typeof assets.$inferSelect, 'id' | 'filename' | 'mimeType' | 'size'>;

/** The map contains only active assets selected within the document workspace. */
export function validateHtmlAssetMetadata(
  content: EditorDocument,
  visibleAssets: ReadonlyMap<string, HtmlAssetMetadata>,
): void {
  const visit = (node: EditorBlock): void => {
    if (node.type === 'htmlEmbed') {
      const attrs = node.attrs ?? {};
      const assetId = typeof attrs.assetId === 'string' ? attrs.assetId : '';
      const asset = visibleAssets.get(assetId);
      if (asset === undefined) throw new AssetNotFoundError(assetId);
      if (
        asset.mimeType !== 'text/html' ||
        attrs.mimeType !== asset.mimeType ||
        attrs.filename !== asset.filename ||
        attrs.size !== asset.size
      ) {
        throw new ContentProtocolError('content_invalid', {
          blockId: attrs.blockId,
          assetId,
          message: 'HTML node metadata does not match the active workspace asset.',
        });
      }
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(content);
}

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

async function lockWorkspaceTree(transaction: Transaction, workspaceId: WorkspaceId): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`);
}

const intervalMilliseconds = 10 * 60 * 1_000;
const retainedVersionCount = 20;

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

export class DrizzleDocumentWriteAdapter implements DocumentWritePort, DocumentVersionWritePort, DocumentChangesPort {
  constructor(private readonly db: Pick<DatabaseClient, 'transaction'>) {}

  async change(input: Parameters<DocumentChangesPort['change']>[0]): Promise<DocumentChangeResult> {
    // Object key order has no semantic meaning; operation array order does.
    const canonicalRequest = JSON.stringify(input.request, (_key, value: unknown) => {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
      }
      return value;
    });
    const requestHash = createHash('sha256').update(canonicalRequest).digest('hex');
    return this.db.transaction(async transaction => {
      await lockWorkspaceTree(transaction, input.workspaceId);
      const [receipt] = await transaction
        .select()
        .from(documentChanges)
        .where(
          and(
            eq(documentChanges.workspaceId, input.workspaceId),
            eq(documentChanges.documentId, input.documentId),
            eq(documentChanges.actorId, input.actorId),
            eq(documentChanges.idempotencyKey, input.request.idempotencyKey),
          ),
        );
      if (receipt !== undefined) {
        if (receipt.requestHash !== requestHash) throw new IdempotencyConflictError();
        if (!input.preview) {
          const result = receipt.response as DocumentChangeResult;
          return {
            ...result,
            replayed: true,
            document: {
              ...result.document,
              createdAt: new Date(result.document.createdAt),
              updatedAt: new Date(result.document.updatedAt),
              trashedAt: result.document.trashedAt === null ? null : new Date(result.document.trashedAt),
            },
          };
        }
      }
      const current = await this.requireCurrentDocument(transaction, input.workspaceId, input.documentId);
      if (current.revision !== input.request.baseRevision) {
        throw new RevisionConflictError(input.request.baseRevision, current.revision);
      }
      const migrated = migrateEditorDocument(current.content, current.contentSchemaVersion);
      const mediaIds = [
        ...new Set(
          input.request.operations.flatMap(operation =>
            operation.type === 'replaceImage'
              ? [operation.assetId]
              : operation.type === 'replaceDiagram'
                ? [operation.sourceAssetId, operation.previewAssetId]
                : [],
          ),
        ),
      ];
      const mediaAssets = mediaIds.length
        ? await transaction
            .select()
            .from(assets)
            .where(
              and(eq(assets.workspaceId, input.workspaceId), eq(assets.status, 'active'), inArray(assets.id, mediaIds)),
            )
        : [];
      const mediaMap = new Map(mediaAssets.map(asset => [asset.id, asset]));
      for (const id of mediaIds) if (!mediaMap.has(id)) throw new AssetNotFoundError(id);
      const applied = applyContentOperations(migrated.content, input.request.operations, { assets: mediaMap });
      const document = Document.hydrate(current);
      document.update({
        content: applied.content,
        contentSchemaVersion: migrated.contentSchemaVersion,
        ...(input.request.title === undefined ? {} : { title: input.request.title }),
        baseRevision: input.request.baseRevision,
        now: input.now,
      });
      const result: DocumentChangeResult = {
        document: document.snapshot(),
        changedBlockIds: applied.changedBlockIds,
        summary: summarizeContentChanges({ title: current.title, content: migrated.content }, document.snapshot()),
        replayed: false,
        preview: input.preview,
      };
      await this.validateAssetReferences(transaction, result.document);
      if (input.preview) return result;
      await this.insertVersion(transaction, current, input.actorId, 'api', 'before-change', input.now);
      await this.persistInTransaction(transaction, { document, expectedRevision: input.request.baseRevision });
      await this.insertVersion(transaction, result.document, input.actorId, 'api', 'change', input.now);
      await transaction.insert(documentChanges).values({
        workspaceId: input.workspaceId,
        documentId: input.documentId,
        actorId: input.actorId,
        idempotencyKey: input.request.idempotencyKey,
        requestHash,
        source: 'api',
        baseRevision: input.request.baseRevision,
        resultingRevision: result.document.revision,
        response: result,
        createdAt: input.now,
      });
      await persistChangeAssetReferences(transaction, {
        workspaceId: input.workspaceId,
        documentId: input.documentId,
        actorId: input.actorId,
        idempotencyKey: input.request.idempotencyKey,
        document: result.document,
      });
      return result;
    });
  }

  async persist(input: DocumentWrite): Promise<void> {
    await this.db.transaction(async transaction => {
      await lockWorkspaceTree(transaction, input.document.snapshot().workspaceId);
      await this.persistInTransaction(transaction, input);
    });
  }

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation, options?: DocumentTreeMutationOptions) {
    return this.db.transaction(async transaction => {
      await lockWorkspaceTree(transaction, workspaceId);
      const creation = options?.creation;
      if (creation !== undefined) {
        const [operation] = await transaction
          .select({
            documentId: documentCreationOperations.documentId,
            requestHash: documentCreationOperations.requestHash,
          })
          .from(documentCreationOperations)
          .where(
            and(
              eq(documentCreationOperations.workspaceId, workspaceId),
              eq(documentCreationOperations.actorId, creation.actorId),
              eq(documentCreationOperations.operationId, creation.operationId),
            ),
          );
        if (operation !== undefined) {
          if (operation.requestHash !== creation.requestHash) throw new IdempotencyConflictError();
          const [existing] = await transaction
            .select()
            .from(documents)
            .where(and(eq(documents.workspaceId, workspaceId), eq(documents.id, operation.documentId)));
          if (existing === undefined) throw new DocumentNotFoundError(operation.documentId);
          return toDocument(existing).snapshot();
        }
      }
      const current = await transaction
        .select(documentTreeColumns)
        .from(documents)
        .where(
          and(
            eq(documents.workspaceId, workspaceId),
            options?.includeTrashed === true ? undefined : eq(documents.status, 'active'),
          ),
        );
      const change = mutation(current.map(toDocumentTree));
      for (const write of change.treeWrites ?? []) await this.persistTreeInTransaction(transaction, write);
      for (const write of change.writes) {
        await this.persistInTransaction(transaction, write);
      }
      if (creation !== undefined)
        await transaction
          .insert(documentCreationOperations)
          .values({ workspaceId, ...creation, documentId: change.document.id, createdAt: new Date() });
      if ('content' in change.document) return change.document;
      const [selected] = await transaction
        .select()
        .from(documents)
        .where(and(eq(documents.workspaceId, workspaceId), eq(documents.id, change.document.id)));
      if (!selected) throw new DocumentNotFoundError(change.document.id);
      return toDocument(selected).snapshot();
    });
  }

  async checkpoint(input: Parameters<DocumentVersionWritePort['checkpoint']>[0]): Promise<DocumentVersionMetadata> {
    return this.db.transaction(async transaction => {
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
    return this.db.transaction(async transaction => {
      await lockWorkspaceTree(transaction, input.workspaceId);
      const current = await this.requireCurrentDocument(transaction, input.workspaceId, input.documentId);
      if (current.revision !== input.baseRevision) {
        throw new RevisionConflictError(input.baseRevision, current.revision);
      }
      const [selectedRow] = await transaction
        .select()
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.workspaceId, input.workspaceId),
            eq(documentVersions.documentId, input.documentId),
            eq(documentVersions.id, input.versionId),
          ),
        );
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
      });
      await this.insertVersion(transaction, restoredSnapshot, input.actorId, 'web', 'restore', input.now);
      return restoredSnapshot;
    });
  }

  async persistTreeInTransaction(
    transaction: Transaction,
    { tree, expectedRevision }: DocumentTreeWrite,
  ): Promise<void> {
    const [updated] = await transaction
      .update(documents)
      .set({
        parentId: tree.parentId,
        sortOrder: tree.sortOrder,
        manualSortOrder: tree.manualSortOrder,
        status: tree.status,
        trashedAt: tree.trashedAt,
        trashBatchId: tree.trashBatchId,
        revision: tree.revision,
        updatedAt: tree.updatedAt,
      })
      .where(
        and(
          eq(documents.id, tree.id),
          eq(documents.workspaceId, tree.workspaceId),
          eq(documents.revision, expectedRevision),
        ),
      )
      .returning({ revision: documents.revision });
    if (!updated) {
      const [current] = await transaction
        .select({ revision: documents.revision })
        .from(documents)
        .where(and(eq(documents.id, tree.id), eq(documents.workspaceId, tree.workspaceId)));
      throw new RevisionConflictError(expectedRevision, current?.revision ?? expectedRevision);
    }
    await transaction
      .update(documentSearch)
      .set({ updatedAt: tree.updatedAt })
      .where(and(eq(documentSearch.documentId, tree.id), eq(documentSearch.workspaceId, tree.workspaceId)));
  }

  /** Infrastructure-only: caller owns the same database transaction and workspace tree lock. */
  async persistInTransaction(transaction: Transaction, input: DocumentWrite): Promise<void> {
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
          manualSortOrder: snapshot.manualSortOrder,
          content: snapshot.content,
          contentSchemaVersion: snapshot.contentSchemaVersion,
          revision: snapshot.revision,
          status: snapshot.status,
          trashedAt: snapshot.trashedAt,
          trashBatchId: snapshot.trashBatchId,
          updatedAt: snapshot.updatedAt,
        })
        .where(
          and(
            eq(documents.id, snapshot.id),
            eq(documents.workspaceId, snapshot.workspaceId),
            eq(documents.revision, input.expectedRevision),
          ),
        )
        .returning({ revision: documents.revision });

      if (updated === undefined) {
        const [current] = await transaction
          .select({ revision: documents.revision })
          .from(documents)
          .where(and(eq(documents.id, snapshot.id), eq(documents.workspaceId, snapshot.workspaceId)));
        throw new RevisionConflictError(input.expectedRevision, current?.revision ?? input.expectedRevision);
      }
    }

    const assetReferences = extractAssetReferences(snapshot.content);
    const links = extractInternalDocumentLinks(snapshot.content);
    const searchBlocks = extractSearchBlocks(snapshot.content);
    await this.validateAssetReferences(transaction, snapshot);

    await transaction
      .delete(documentAssetReferences)
      .where(
        and(
          eq(documentAssetReferences.documentId, snapshot.id),
          eq(documentAssetReferences.workspaceId, snapshot.workspaceId),
        ),
      );

    if (assetReferences.length > 0) {
      await transaction.insert(documentAssetReferences).values(
        assetReferences.map(reference => ({
          workspaceId: snapshot.workspaceId,
          documentId: snapshot.id,
          blockId: reference.blockId,
          assetId: reference.assetId,
          createdAt,
        })),
      );
    }

    await markDocumentAssetReferencesProjected(transaction, snapshot);

    await transaction
      .delete(documentLinks)
      .where(and(eq(documentLinks.sourceDocumentId, snapshot.id), eq(documentLinks.workspaceId, snapshot.workspaceId)));

    if (links.length > 0) {
      await transaction.insert(documentLinks).values(
        links.map(link => ({
          workspaceId: snapshot.workspaceId,
          sourceDocumentId: snapshot.id,
          sourceBlockId: link.sourceBlockId,
          targetDocumentId: link.targetDocumentId,
          targetBlockId: link.targetBlockId,
          createdAt,
        })),
      );
    }

    await transaction
      .insert(documentSearch)
      .values({
        documentId: snapshot.id,
        workspaceId: snapshot.workspaceId,
        title: snapshot.title,
        bodyText: searchBlocks.map(block => block.text).join('\n'),
        blocks: searchBlocks,
        updatedAt: snapshot.updatedAt,
      })
      .onConflictDoUpdate({
        target: documentSearch.documentId,
        set: {
          workspaceId: snapshot.workspaceId,
          title: snapshot.title,
          bodyText: searchBlocks.map(block => block.text).join('\n'),
          blocks: searchBlocks,
          updatedAt: snapshot.updatedAt,
        },
      });

    if (input.tags !== undefined) {
      const normalizedByName = new Map<string, ReturnType<typeof normalizeTagName>>();
      for (const rawName of input.tags) {
        const normalized = normalizeTagName(rawName);
        if (!normalizedByName.has(normalized.normalizedName))
          normalizedByName.set(normalized.normalizedName, normalized);
      }
      if (normalizedByName.size > maxDocumentTags) throw new TooManyDocumentTagsError(maxDocumentTags);
      const normalizedTags = [...normalizedByName.values()];
      if (normalizedTags.length > 0) {
        await transaction
          .insert(tags)
          .values(
            normalizedTags.map(tag => ({
              workspaceId: snapshot.workspaceId,
              name: tag.name,
              normalizedName: tag.normalizedName,
              createdAt,
            })),
          )
          .onConflictDoNothing({ target: [tags.workspaceId, tags.normalizedName] });
      }
      const selectedTags =
        normalizedTags.length === 0
          ? []
          : await transaction
              .select({ id: tags.id })
              .from(tags)
              .where(
                and(
                  eq(tags.workspaceId, snapshot.workspaceId),
                  inArray(
                    tags.normalizedName,
                    normalizedTags.map(tag => tag.normalizedName),
                  ),
                ),
              );
      await transaction.delete(documentTags).where(eq(documentTags.documentId, snapshot.id));
      if (selectedTags.length > 0) {
        await transaction
          .insert(documentTags)
          .values(selectedTags.map(tag => ({ documentId: snapshot.id, tagId: tag.id })));
      }
    }

    if (input.history !== undefined) {
      const latest = await this.latestVersion(transaction, snapshot.workspaceId, snapshot.id);
      const shouldCreate =
        input.history.reason === 'initial' ||
        ((latest === undefined || input.history.now.getTime() - latest.createdAt.getTime() >= intervalMilliseconds) &&
          (latest === undefined || !hasSameVersionContent(latest, snapshot)));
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

  private async validateAssetReferences(transaction: Transaction, snapshot: DocumentSnapshot): Promise<void> {
    const assetReferences = extractAssetReferences(snapshot.content);
    const referencedAssetIds = [...new Set(assetReferences.map(({ assetId }) => assetId))];
    if (referencedAssetIds.length > 0) {
      const visibleAssets = await transaction
        .select({ id: assets.id, filename: assets.filename, mimeType: assets.mimeType, size: assets.size })
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, snapshot.workspaceId),
            eq(assets.status, 'active'),
            inArray(assets.id, referencedAssetIds),
          ),
        );
      const visibleAssetIds = new Set(visibleAssets.map(({ id }) => id));
      const missingAssetId = referencedAssetIds.find(assetId => !visibleAssetIds.has(assetId));
      if (missingAssetId !== undefined) throw new AssetNotFoundError(missingAssetId);
      validateHtmlAssetMetadata(snapshot.content, new Map(visibleAssets.map(asset => [asset.id, asset])));
    }
  }

  private async requireCurrentDocument(
    transaction: Transaction,
    workspaceId: WorkspaceId,
    documentId: string,
  ): Promise<DocumentSnapshot> {
    const [row] = await transaction
      .select()
      .from(documents)
      .where(and(eq(documents.workspaceId, workspaceId), eq(documents.id, documentId), eq(documents.status, 'active')));
    if (row === undefined) throw new DocumentNotFoundError(documentId);
    return toDocument(row).snapshot();
  }

  private async latestVersion(
    transaction: Transaction,
    workspaceId: WorkspaceId,
    documentId: string,
  ): Promise<DocumentVersionSnapshot | undefined> {
    const [row] = await transaction
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.workspaceId, workspaceId), eq(documentVersions.documentId, documentId)))
      .orderBy(desc(documentVersions.revision), desc(documentVersions.createdAt), desc(documentVersions.id))
      .limit(1);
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
    await persistVersionAssetReferences(transaction, snapshot);
    // Every insertion path shares retention in the same document-write transaction.
    // Revision breaks timestamp ties so a restore keeps its resulting snapshot.
    const obsolete = transaction
      .select({ id: documentVersions.id })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.workspaceId, snapshot.workspaceId),
          eq(documentVersions.documentId, snapshot.documentId),
        ),
      )
      .orderBy(desc(documentVersions.revision), desc(documentVersions.createdAt), desc(documentVersions.id))
      .offset(retainedVersionCount);
    await transaction
      .delete(documentVersions)
      .where(
        and(
          eq(documentVersions.workspaceId, snapshot.workspaceId),
          eq(documentVersions.documentId, snapshot.documentId),
          inArray(documentVersions.id, obsolete),
        ),
      );
    return version.metadata();
  }
}
