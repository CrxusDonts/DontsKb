import { createHash, randomUUID } from 'node:crypto';
import { fromMarkdown } from '@dontskb/editor/markdown';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { DatabaseClient } from '../../../db/client';
import {
  assets,
  captureAssetReferences,
  captureDocumentLinks,
  captureDocumentPreviews,
  captures,
  documents,
  workspaceMembers,
} from '../../../db/schema';
import { Document } from '../../knowledge/domain/document';
import { normalizeDocumentTitle } from '../../knowledge/domain/document-title';
import { hasManualSiblingOrder, normalizeSiblingOrder } from '../../knowledge/domain/document-tree';
import { toDocument } from '../../knowledge/infrastructure/document-mapper';
import { DrizzleDocumentWriteAdapter } from '../../knowledge/infrastructure/drizzle-document-write-adapter';
import type {
  CaptureDocumentCommit,
  CaptureDocumentPort,
  CaptureDocumentPreview,
  CaptureDocumentReceipt,
} from '../application/capture-document-port';
import { buildCaptureDocumentMarkdown } from '../application/capture-document-service';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
} from '../application/capture-service';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
export const captureDocumentPreviewLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const previewCleanupBatchSize = 50;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class DrizzleCaptureDocumentWriter implements CaptureDocumentPort {
  private readonly writer: DrizzleDocumentWriteAdapter;
  constructor(
    private readonly db: DatabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.writer = new DrizzleDocumentWriteAdapter(db);
  }
  /** Expiry is also enforced at commit; storage cleanup is bounded and opportunistic. */
  private async cleanupExpiredPreviews(tx: Transaction, actor: ActorContext, now: Date) {
    const expired = and(
      eq(captureDocumentPreviews.workspaceId, actor.workspaceId),
      eq(captureDocumentPreviews.actorId, actor.userId),
      isNull(captureDocumentPreviews.receipt),
      lte(captureDocumentPreviews.createdAt, new Date(now.getTime() - captureDocumentPreviewLifetimeMs)),
    );
    // Commit locks this same row before reading or storing its immutable receipt.
    // Skipping locks keeps cleanup from delaying in-flight commits, and all locks
    // are acquired before the new preview's capture row (the commit lock order).
    // Bound candidate discovery before locking: LIMIT after SKIP LOCKED could
    // otherwise scan arbitrarily many locked rows trying to fill its batch.
    const oldest = tx
      .select({ id: captureDocumentPreviews.clientOperationId })
      .from(captureDocumentPreviews)
      .where(expired)
      .orderBy(captureDocumentPreviews.createdAt, captureDocumentPreviews.clientOperationId)
      .limit(previewCleanupBatchSize);
    const candidates = await tx
      .select({ id: captureDocumentPreviews.clientOperationId })
      .from(captureDocumentPreviews)
      .where(and(expired, inArray(captureDocumentPreviews.clientOperationId, oldest)))
      .orderBy(captureDocumentPreviews.createdAt, captureDocumentPreviews.clientOperationId)
      .for('update', { skipLocked: true });
    if (candidates.length)
      await tx.delete(captureDocumentPreviews).where(
        and(
          expired,
          inArray(
            captureDocumentPreviews.clientOperationId,
            candidates.map(row => row.id),
          ),
        ),
      );
  }
  private async authorized(tx: Transaction, actor: ActorContext) {
    const [member] = await tx
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, actor.workspaceId), eq(workspaceMembers.userId, actor.userId)))
      .for('share');
    if (!member) throw new CaptureAccessDeniedError();
  }
  private async capture(tx: Transaction, actor: ActorContext, id: string, active = true) {
    const [row] = await tx
      .select()
      .from(captures)
      .where(and(eq(captures.workspaceId, actor.workspaceId), eq(captures.actorId, actor.userId), eq(captures.id, id)))
      .for('update');
    if (!row) throw new CaptureNotFoundError();
    if (active && row.trashedAt) throw new CaptureRevisionConflictError();
    return row;
  }
  private async requireDocuments(tx: Transaction, actor: ActorContext, ids: string[]) {
    if (!ids.length) return;
    const rows = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.workspaceId, actor.workspaceId), inArray(documents.id, ids)));
    if (rows.length !== new Set(ids).size) throw new CaptureNotFoundError();
    if (rows.some(row => row.status !== 'active')) throw new CaptureRevisionConflictError();
  }
  private async summary(tx: Transaction, actor: ActorContext, id: string) {
    const rows = await tx
      .select({ documentId: documents.id, title: documents.title, status: documents.status })
      .from(captureDocumentLinks)
      .innerJoin(
        documents,
        and(
          eq(documents.id, captureDocumentLinks.documentId),
          eq(documents.workspaceId, captureDocumentLinks.workspaceId),
        ),
      )
      .where(and(eq(captureDocumentLinks.workspaceId, actor.workspaceId), eq(captureDocumentLinks.captureId, id)))
      .orderBy(documents.title, documents.id);
    return rows.map(row => ({ ...row, status: row.status as 'active' | 'trashed' }));
  }
  async links(actor: ActorContext, id: string) {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await this.capture(tx, actor, id, false);
      return this.summary(tx, actor, id);
    });
  }
  async link(actor: ActorContext, id: string, documentIds: string[]) {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      await this.capture(tx, actor, id);
      const ids = [...new Set(documentIds)];
      await this.requireDocuments(tx, actor, ids);
      await tx
        .insert(captureDocumentLinks)
        .values(
          ids.map(documentId => ({ workspaceId: actor.workspaceId, captureId: id, documentId, createdAt: new Date() })),
        )
        .onConflictDoNothing();
      return this.summary(tx, actor, id);
    });
  }
  async unlink(actor: ActorContext, id: string, documentId: string) {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await this.capture(tx, actor, id);
      // Removing a relation to a now-trashed page is allowed; the page is never changed.
      const [page] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.workspaceId, actor.workspaceId), eq(documents.id, documentId)));
      if (!page) throw new CaptureNotFoundError();
      await tx
        .delete(captureDocumentLinks)
        .where(
          and(
            eq(captureDocumentLinks.workspaceId, actor.workspaceId),
            eq(captureDocumentLinks.captureId, id),
            eq(captureDocumentLinks.documentId, documentId),
          ),
        );
      return this.summary(tx, actor, id);
    });
  }
  async preview(
    actor: ActorContext,
    id: string,
    input: { baseRevision: number; title?: string | undefined; parentId: string | null },
  ): Promise<CaptureDocumentPreview> {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      const now = this.now();
      await this.cleanupExpiredPreviews(tx, actor, now);
      const capture = await this.capture(tx, actor, id);
      if (capture.revision !== input.baseRevision) throw new CaptureRevisionConflictError();
      await this.requireDocuments(tx, actor, input.parentId ? [input.parentId] : []);
      const refs = await tx
        .select({ id: captureAssetReferences.assetId })
        .from(captureAssetReferences)
        .where(
          and(
            eq(captureAssetReferences.workspaceId, actor.workspaceId),
            eq(captureAssetReferences.captureId, id),
            eq(captureAssetReferences.role, 'content'),
          ),
        )
        .orderBy(captureAssetReferences.assetId);
      const assetIds = refs.map(ref => ref.id);
      const payload = {
        captureId: id,
        captureRevision: capture.revision,
        title: normalizeDocumentTitle(
          input.title ??
            (
              capture.userTitle ??
              capture.previewTitle ??
              capture.rawText.split(/\r?\n/).find(line => line.trim()) ??
              '整理的卡片'
            )
              .trim()
              .slice(0, 500)
              .replace(/[\uD800-\uDBFF]$/, ''),
        ),
        markdown: buildCaptureDocumentMarkdown(capture, assetIds),
        parentId: input.parentId,
        sourceUrl: capture.sourceUrl,
        clientOperationId: randomUUID(),
      };
      const preview = { ...payload, digest: hash({ ...payload, assetIds }) };
      await tx.insert(captureDocumentPreviews).values({
        clientOperationId: payload.clientOperationId,
        workspaceId: actor.workspaceId,
        actorId: actor.userId,
        captureId: id,
        digest: preview.digest,
        payload: preview,
        assetIds,
        createdAt: now,
      });
      return preview;
    });
  }
  async createDocumentFromCapture(
    actor: ActorContext,
    id: string,
    input: CaptureDocumentCommit,
  ): Promise<CaptureDocumentReceipt> {
    const requestHash = hash({
      baseRevision: input.baseRevision,
      title: input.title,
      markdown: input.markdown,
      parentId: input.parentId,
      digest: input.digest,
      clientOperationId: input.clientOperationId,
    });
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      const [record] = await tx
        .select()
        .from(captureDocumentPreviews)
        .where(
          and(
            eq(captureDocumentPreviews.clientOperationId, input.clientOperationId),
            eq(captureDocumentPreviews.workspaceId, actor.workspaceId),
            eq(captureDocumentPreviews.actorId, actor.userId),
            eq(captureDocumentPreviews.captureId, id),
          ),
        )
        .for('update');
      if (!record) throw new CaptureOperationConflictError();
      if (record.receipt) {
        if (record.requestHash !== requestHash) throw new CaptureOperationConflictError();
        return record.receipt as CaptureDocumentReceipt;
      }
      if (record.createdAt.getTime() <= this.now().getTime() - captureDocumentPreviewLifetimeMs)
        throw new CaptureOperationConflictError();
      const preview = record.payload as CaptureDocumentPreview;
      if (
        record.digest !== input.digest ||
        preview.captureRevision !== input.baseRevision ||
        preview.title !== input.title ||
        preview.markdown !== input.markdown ||
        preview.parentId !== input.parentId
      )
        throw new CaptureOperationConflictError();
      const capture = await this.capture(tx, actor, id);
      if (capture.revision !== input.baseRevision) throw new CaptureRevisionConflictError();
      await this.requireDocuments(tx, actor, input.parentId ? [input.parentId] : []);
      const media = record.assetIds.length
        ? await tx
            .select()
            .from(assets)
            .where(
              and(
                eq(assets.workspaceId, actor.workspaceId),
                eq(assets.status, 'active'),
                inArray(assets.id, record.assetIds),
              ),
            )
            .for('share')
        : [];
      if (media.length !== record.assetIds.length) throw new CaptureAssetNotFoundError();
      const mediaMap = new Map(media.map(asset => [`https://capture-assets.invalid/${asset.id}`, asset]));
      const content = fromMarkdown(preview.markdown, {
        assetReference: href => {
          const asset = mediaMap.get(href);
          return asset
            ? { assetId: asset.id, filename: asset.filename, mimeType: asset.mimeType, size: asset.size }
            : null;
        },
      }).content;
      const now = new Date();
      const rows = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.workspaceId, actor.workspaceId), eq(documents.status, 'active')));
      const siblings = rows.map(row => toDocument(row).snapshot()).filter(row => row.parentId === input.parentId);
      const manual = hasManualSiblingOrder(siblings);
      const normalized = manual ? normalizeSiblingOrder(siblings) : siblings;
      for (const next of normalized) {
        const previous = siblings.find(row => row.id === next.id)!;
        if (previous.sortOrder !== next.sortOrder || previous.manualSortOrder !== next.manualSortOrder) {
          const sibling = Document.hydrate(previous);
          sibling.move({
            parentId: next.parentId,
            sortOrder: next.sortOrder,
            manualSortOrder: next.manualSortOrder,
            baseRevision: previous.revision,
            now,
          });
          await this.writer.persistInTransaction(tx, { document: sibling, expectedRevision: previous.revision });
        }
      }
      const document = Document.create({
        id: randomUUID() as DocumentId,
        workspaceId: actor.workspaceId,
        title: input.title,
        parentId: input.parentId as DocumentId | null,
        sortOrder: manual ? generateKeyBetween(normalized.at(-1)?.sortOrder ?? null, null) : 'a0',
        manualSortOrder: manual,
        content,
        now,
      });
      await this.writer.persistInTransaction(tx, {
        document,
        expectedRevision: null,
        history: { actorId: actor.userId, source: 'api', reason: 'initial', now },
      });
      const documentId = document.snapshot().id;
      await tx
        .insert(captureDocumentLinks)
        .values({ workspaceId: actor.workspaceId, captureId: id, documentId, createdAt: now });
      await tx
        .update(captures)
        .set({ revision: capture.revision + 1, updatedAt: now })
        .where(eq(captures.id, id));
      const receipt = {
        captureId: id,
        documentId,
        captureRevision: capture.revision + 1,
        webPath: `/documents/${documentId}`,
      };
      await tx
        .update(captureDocumentPreviews)
        .set({ receipt, requestHash })
        .where(eq(captureDocumentPreviews.clientOperationId, input.clientOperationId));
      return receipt;
    });
  }
}
