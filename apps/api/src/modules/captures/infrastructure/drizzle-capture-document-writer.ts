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
  captureWorkflowOperations,
  captures,
  documents,
  workspaceMembers,
} from '../../../db/schema';
import { Document } from '../../knowledge/domain/document';
import { normalizeDocumentTitle } from '../../knowledge/domain/document-title';
import { hasManualSiblingOrder, normalizeSiblingOrder } from '../../knowledge/domain/document-tree';
import { changeDocumentTree } from '../../knowledge/domain/document-tree-state';
import { knowledgeTransaction } from '../../knowledge/public/transactions';
import type {
  CaptureDocumentCommit,
  CaptureDocumentPort,
  CaptureDocumentPreview,
  CaptureDocumentReceipt,
} from '../application/capture-document-port';
import { buildCaptureDocumentMarkdown } from '../application/capture-document-service';
import {
  InvalidCaptureRequestError,
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
} from '../application/capture-service';

import type {
  CaptureWorkflowPort,
  CaptureBatchInput,
  CaptureBatchReceipt,
  CaptureMergeInput,
  CaptureMergePreview,
  CaptureMergeReceipt,
  CaptureSelection,
  CaptureSuggestionBinding,
} from '../application/capture-workflow-port';
import { transitionCaptureOrganization, InvalidCaptureTransitionError } from '../domain/capture-workflow';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
export const captureDocumentPreviewLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const previewCleanupBatchSize = 50;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class DrizzleCaptureDocumentWriter implements CaptureDocumentPort, CaptureWorkflowPort {
  constructor(
    private readonly db: DatabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {}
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
    if (active && (row.trashedAt || row.organizationState === 'archived')) throw new CaptureRevisionConflictError();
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
  private generatedRelation(actor: ActorContext, captureId: string, documentId: string) {
    return sql<boolean>`exists (select 1 from ${captureDocumentPreviews} where ${captureDocumentPreviews.workspaceId} = ${actor.workspaceId} and ${captureDocumentPreviews.actorId} = ${actor.userId} and ${captureDocumentPreviews.captureId} = ${captureId} and ${captureDocumentPreviews.receipt}->>'documentId' = ${documentId}) or exists (select 1 from ${captureWorkflowOperations} where ${captureWorkflowOperations.workspaceId} = ${actor.workspaceId} and ${captureWorkflowOperations.actorId} = ${actor.userId} and ${captureWorkflowOperations.kind} = 'merge' and ${captureWorkflowOperations.receipt}->>'documentId' = ${documentId} and (${captureWorkflowOperations.receipt}->'items') @> ${JSON.stringify([{ id: captureId }])}::jsonb)`;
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
      const capture = await this.capture(tx, actor, id);
      const ids = [...new Set(documentIds)];
      await this.requireDocuments(tx, actor, ids);
      const added = await tx
        .insert(captureDocumentLinks)
        .values(
          ids.map(documentId => ({
            workspaceId: actor.workspaceId,
            captureId: id,
            documentId,
            generated: this.generatedRelation(actor, id, documentId),
            createdAt: new Date(),
          })),
        )
        .onConflictDoNothing()
        .returning({ id: captureDocumentLinks.documentId });
      if (added.length || capture.organizationState !== 'organized')
        await tx
          .update(captures)
          .set({ organizationState: 'organized', revision: capture.revision + 1, updatedAt: this.now() })
          .where(eq(captures.id, id));
      return this.summary(tx, actor, id);
    });
  }
  async unlink(actor: ActorContext, id: string, documentId: string) {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      const capture = await this.capture(tx, actor, id);
      // Removing a relation to a now-trashed page is allowed; the page is never changed.
      const [page] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.workspaceId, actor.workspaceId), eq(documents.id, documentId)));
      if (!page) throw new CaptureNotFoundError();
      const removed = await tx
        .delete(captureDocumentLinks)
        .where(
          and(
            eq(captureDocumentLinks.workspaceId, actor.workspaceId),
            eq(captureDocumentLinks.captureId, id),
            eq(captureDocumentLinks.documentId, documentId),
          ),
        )
        .returning({ id: captureDocumentLinks.documentId });
      const remaining = await this.summary(tx, actor, id);
      if (removed.length)
        await tx
          .update(captures)
          .set({
            organizationState: remaining.some(page => page.status === 'active') ? 'organized' : 'pending',
            revision: capture.revision + 1,
            updatedAt: this.now(),
          })
          .where(eq(captures.id, id));
      return remaining;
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
      const documentId = await this.persistReviewedPage(tx, actor, preview, record.assetIds);
      const now = this.now();
      await tx
        .insert(captureDocumentLinks)
        .values({ workspaceId: actor.workspaceId, captureId: id, documentId, generated: true, createdAt: now });
      await tx
        .update(captures)
        .set({ organizationState: 'organized', revision: capture.revision + 1, updatedAt: now })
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
  private async persistReviewedPage(
    tx: Transaction,
    actor: ActorContext,
    preview: { markdown: string; title: string; parentId: string | null },
    assetIds: string[],
  ) {
    const media = assetIds.length
      ? await tx
          .select()
          .from(assets)
          .where(
            and(eq(assets.workspaceId, actor.workspaceId), eq(assets.status, 'active'), inArray(assets.id, assetIds)),
          )
          .for('share')
      : [];
    if (media.length !== assetIds.length) throw new CaptureAssetNotFoundError();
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
    const knowledge = knowledgeTransaction(tx);
    const siblings = await knowledge.siblings(actor.workspaceId, preview.parentId);
    const manual = hasManualSiblingOrder(siblings);
    const normalized = manual ? normalizeSiblingOrder(siblings) : siblings;
    for (const next of normalized) {
      const previous = siblings.find(row => row.id === next.id)!;
      if (previous.sortOrder !== next.sortOrder || previous.manualSortOrder !== next.manualSortOrder) {
        const tree = changeDocumentTree(
          previous,
          {
            parentId: next.parentId,
            sortOrder: next.sortOrder,
            manualSortOrder: next.manualSortOrder,
          },
          previous.revision,
          now,
        );
        await knowledge.persistTree({ tree, expectedRevision: previous.revision });
      }
    }
    const document = Document.create({
      id: randomUUID() as DocumentId,
      workspaceId: actor.workspaceId,
      title: preview.title,
      parentId: preview.parentId as DocumentId | null,
      sortOrder: manual ? generateKeyBetween(normalized.at(-1)?.sortOrder ?? null, null) : 'a0',
      manualSortOrder: manual,
      content,
      now,
    });
    await knowledge.persist({
      document,
      expectedRevision: null,
      history: { actorId: actor.userId, source: 'api', reason: 'initial', now },
    });
    return document.snapshot().id;
  }

  private async selected(tx: Transaction, actor: ActorContext, items: CaptureSelection, restoring = false) {
    const rows: (typeof captures.$inferSelect)[] = [];
    for (const item of [...items].sort((a, b) => a.id.localeCompare(b.id))) {
      const row = await this.capture(tx, actor, item.id, false);
      if (
        row.trashedAt ||
        row.revision !== item.baseRevision ||
        row.revision >= 2147483647 ||
        (!restoring && row.organizationState === 'archived')
      )
        throw new CaptureRevisionConflictError();
      rows.push(row);
    }
    return items.map(item => rows.find(row => row.id === item.id)!);
  }
  private async operation(tx: Transaction, actor: ActorContext, id: string) {
    const [record] = await tx
      .select()
      .from(captureWorkflowOperations)
      .where(
        and(
          eq(captureWorkflowOperations.clientOperationId, id),
          eq(captureWorkflowOperations.workspaceId, actor.workspaceId),
          eq(captureWorkflowOperations.actorId, actor.userId),
        ),
      )
      .for('update');
    return record;
  }
  private async insertOperation(
    tx: Transaction,
    actor: ActorContext,
    id: string,
    kind: string,
    digest: string,
    payload: unknown,
    receipt: unknown = null,
  ) {
    const rows = await tx
      .insert(captureWorkflowOperations)
      .values({
        clientOperationId: id,
        workspaceId: actor.workspaceId,
        actorId: actor.userId,
        kind,
        digest,
        payload,
        receipt,
        createdAt: this.now(),
      })
      .onConflictDoNothing()
      .returning({ id: captureWorkflowOperations.clientOperationId });
    if (!rows.length) throw new CaptureOperationConflictError();
  }
  async batch(actor: ActorContext, input: CaptureBatchInput): Promise<CaptureBatchReceipt> {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      const digest = hash(input);
      const record = await this.operation(tx, actor, input.clientOperationId);
      if (record) {
        if (record.kind !== 'batch' || record.digest !== digest || !record.receipt)
          throw new CaptureOperationConflictError();
        return record.receipt as CaptureBatchReceipt;
      }
      const rows = await this.selected(tx, actor, input.items, input.action === 'restore');
      if (input.action === 'link') await this.requireDocuments(tx, actor, [input.documentId!]);
      const next = rows.map(row => {
        try {
          return transitionCaptureOrganization(row, input.action === 'link' ? 'organize' : input.action);
        } catch (error) {
          if (error instanceof InvalidCaptureTransitionError) throw new CaptureRevisionConflictError();
          throw error;
        }
      });
      const items: CaptureBatchReceipt['items'] = [];
      for (const [index, row] of rows.entries()) {
        if (input.action === 'link')
          await tx
            .insert(captureDocumentLinks)
            .values({
              workspaceId: actor.workspaceId,
              captureId: row.id,
              documentId: input.documentId!,
              generated: this.generatedRelation(actor, row.id, input.documentId!),
              createdAt: this.now(),
            })
            .onConflictDoNothing();
        await tx
          .update(captures)
          .set({ ...next[index]!, revision: row.revision + 1, updatedAt: this.now() })
          .where(eq(captures.id, row.id));
        items.push({ id: row.id, revision: row.revision + 1, organizationState: next[index]!.organizationState });
      }
      const receipt = { clientOperationId: input.clientOperationId, items };
      await this.insertOperation(tx, actor, input.clientOperationId, 'batch', digest, input, receipt);
      return receipt;
    });
  }
  async mergePreview(actor: ActorContext, input: CaptureMergeInput, synthesis?: string): Promise<CaptureMergePreview> {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      const existing = await this.operation(tx, actor, input.clientOperationId);
      const inputHash = hash({ input, synthesis: synthesis ?? null });
      if (existing) {
        const stored = existing.payload as { preview: CaptureMergePreview; inputHash: string };
        if (existing.kind !== 'merge' || stored.inputHash !== inputHash) throw new CaptureOperationConflictError();
        return stored.preview;
      }
      const rows = await this.selected(tx, actor, input.items);
      await this.requireDocuments(tx, actor, input.parentId ? [input.parentId] : []);
      const refs = await tx
        .select({ captureId: captureAssetReferences.captureId, assetId: captureAssetReferences.assetId })
        .from(captureAssetReferences)
        .where(
          and(
            eq(captureAssetReferences.workspaceId, actor.workspaceId),
            inArray(
              captureAssetReferences.captureId,
              rows.map(row => row.id),
            ),
            eq(captureAssetReferences.role, 'content'),
          ),
        )
        .orderBy(captureAssetReferences.assetId);
      const escape = (text: string) => text.replace(/[\\`*_{}[\]()#+.!>~|]/g, '\\$&').replace(/[\r\n]+/g, ' ');
      const originals = rows
        .map(
          (row, index) =>
            `## ${index + 1}. ${escape(
              row.userTitle ??
                row.previewTitle ??
                row.rawText
                  .split(/\r?\n/)
                  .find(line => line.trim())
                  ?.slice(0, 150) ??
                '原始卡片',
            )}\n\n${buildCaptureDocumentMarkdown(
              row,
              refs.filter(ref => ref.captureId === row.id).map(ref => ref.assetId),
            )}`,
        )
        .join('\n\n---\n\n');
      const markdown = synthesis ? `## 整理建议\n\n${synthesis}\n\n---\n\n# 原始资料\n\n${originals}` : originals;
      if ([...markdown].length > 250000 || markdown.includes('\0'))
        throw new InvalidCaptureRequestError('合并后的内容超过页面上限，请减少选择。');
      const preview = {
        ...input,
        title: normalizeDocumentTitle(input.title),
        markdown,
        digest: hash({ ...input, markdown }),
      };
      await this.insertOperation(tx, actor, input.clientOperationId, 'merge', preview.digest, {
        preview,
        assetIds: [...new Set(refs.map(ref => ref.assetId))],
        inputHash,
      });
      return preview;
    });
  }
  async readPreview(actor: ActorContext, clientOperationId: string) {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      const record = await this.operation(tx, actor, clientOperationId);
      if (
        !record ||
        record.kind !== 'merge' ||
        record.createdAt.getTime() <= this.now().getTime() - captureDocumentPreviewLifetimeMs
      )
        throw new CaptureOperationConflictError();
      return record.payload as { preview: CaptureMergePreview; suggestion?: CaptureSuggestionBinding };
    });
  }
  async bindSuggestion(actor: ActorContext, clientOperationId: string, binding: CaptureSuggestionBinding) {
    await this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      const record = await this.operation(tx, actor, clientOperationId);
      if (!record || record.kind !== 'merge') throw new CaptureOperationConflictError();
      const payload = record.payload as { suggestion?: CaptureSuggestionBinding };
      if (payload.suggestion && hash(payload.suggestion) !== hash(binding)) throw new CaptureOperationConflictError();
      await tx
        .update(captureWorkflowOperations)
        .set({ payload: { ...payload, suggestion: binding } })
        .where(eq(captureWorkflowOperations.clientOperationId, clientOperationId));
    });
  }
  async mergeCommit(actor: ActorContext, clientOperationId: string, digest: string): Promise<CaptureMergeReceipt> {
    return this.db.transaction(async tx => {
      await this.authorized(tx, actor);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
      const record = await this.operation(tx, actor, clientOperationId);
      if (!record || record.kind !== 'merge' || record.digest !== digest) throw new CaptureOperationConflictError();
      if (record.receipt) return record.receipt as CaptureMergeReceipt;
      if (record.createdAt.getTime() <= this.now().getTime() - captureDocumentPreviewLifetimeMs)
        throw new CaptureOperationConflictError();
      const { preview, assetIds } = record.payload as { preview: CaptureMergePreview; assetIds: string[] };
      const rows = await this.selected(tx, actor, preview.items);
      await this.requireDocuments(tx, actor, preview.parentId ? [preview.parentId] : []);
      const documentId = await this.persistReviewedPage(tx, actor, preview, assetIds);
      const items: CaptureBatchReceipt['items'] = [];
      for (const row of rows) {
        await tx.insert(captureDocumentLinks).values({
          workspaceId: actor.workspaceId,
          captureId: row.id,
          documentId,
          generated: true,
          createdAt: this.now(),
        });
        await tx
          .update(captures)
          .set({ organizationState: 'organized', revision: row.revision + 1, updatedAt: this.now() })
          .where(eq(captures.id, row.id));
        items.push({ id: row.id, revision: row.revision + 1, organizationState: 'organized' });
      }
      const receipt = { clientOperationId, items, documentId, webPath: `/documents/${documentId}` };
      await tx
        .update(captureWorkflowOperations)
        .set({ receipt })
        .where(eq(captureWorkflowOperations.clientOperationId, clientOperationId));
      return receipt;
    });
  }
}
