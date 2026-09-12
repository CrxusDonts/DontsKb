import type { ActorContext } from '@dontskb/shared';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { assets, captureAssetReferences, capturePreviewJobs, captures, workspaceMembers } from '../../../db/schema';
import type { CaptureListQuery, CaptureMutation, CaptureStore } from '../application/capture-ports';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  captureReceipt,
} from '../application/capture-service';
import type { Capture } from '../domain/capture';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
const membership = (actor: ActorContext) =>
  and(eq(workspaceMembers.workspaceId, actor.workspaceId), eq(workspaceMembers.userId, actor.userId));
const ownedCapture = (actor: ActorContext, id: string) =>
  and(eq(captures.workspaceId, actor.workspaceId), eq(captures.actorId, actor.userId), eq(captures.id, id));
function toCapture(row: typeof captures.$inferSelect): Capture {
  const { requestHash: _hash, createResponse: _receipt, ...capture } = row;
  return {
    ...capture,
    kind: capture.kind as Capture['kind'],
    source: capture.source as Capture['source'],
    previewStatus: capture.previewStatus as Capture['previewStatus'],
  };
}
export class DrizzleCaptureRepository implements CaptureStore {
  constructor(private readonly db: DatabaseClient) {}
  async isMember(actor: ActorContext) {
    return (
      (await this.db.select({ id: workspaceMembers.userId }).from(workspaceMembers).where(membership(actor)).limit(1))
        .length > 0
    );
  }
  private async lockMember(tx: Transaction, actor: ActorContext) {
    const rows = await tx
      .select({ id: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(membership(actor))
      .for('share');
    if (!rows.length) throw new CaptureAccessDeniedError();
  }
  async findById(workspaceId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(captures)
      .where(and(eq(captures.workspaceId, workspaceId), eq(captures.id, id)))
      .limit(1);
    return row ? toCapture(row) : null;
  }
  async findByClientOperationId(workspaceId: string, actorId: string, operationId: string) {
    const [row] = await this.db
      .select()
      .from(captures)
      .where(
        and(
          eq(captures.workspaceId, workspaceId),
          eq(captures.actorId, actorId),
          eq(captures.clientOperationId, operationId),
        ),
      )
      .limit(1);
    return row ? { capture: toCapture(row), requestHash: row.requestHash } : null;
  }
  async save(capture: Capture, requestHash: string) {
    await this.create(capture, requestHash, []);
  }
  async create(capture: Capture, requestHash: string, assetIds: readonly string[]) {
    return this.db.transaction(async tx => {
      await this.lockMember(tx, { workspaceId: capture.workspaceId, userId: capture.actorId } as ActorContext);
      // Serialize receipt generation per owner so simultaneous URL captures have a consistent duplicate hint.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`captures:${capture.workspaceId}:${capture.actorId}`}, 0))`,
      );
      const duplicates = capture.sourceUrl
        ? await tx
            .select({ id: captures.id })
            .from(captures)
            .where(
              and(
                eq(captures.workspaceId, capture.workspaceId),
                eq(captures.actorId, capture.actorId),
                sql`md5(${captures.sourceUrl}) = md5(${capture.sourceUrl})`,
                eq(captures.sourceUrl, capture.sourceUrl),
                isNull(captures.trashedAt),
              ),
            )
            .limit(1)
        : [];
      const receipt = captureReceipt(capture, duplicates.length > 0);
      const inserted = await tx
        .insert(captures)
        .values({ ...capture, requestHash, createResponse: receipt })
        .onConflictDoNothing({ target: [captures.workspaceId, captures.actorId, captures.clientOperationId] })
        .returning({ id: captures.id });
      if (!inserted.length) {
        const [previous] = await tx
          .select()
          .from(captures)
          .where(
            and(
              eq(captures.workspaceId, capture.workspaceId),
              eq(captures.actorId, capture.actorId),
              eq(captures.clientOperationId, capture.clientOperationId),
            ),
          )
          .limit(1);
        if (!previous || previous.requestHash !== requestHash) throw new CaptureOperationConflictError();
        return { receipt: previous.createResponse, created: false };
      }
      const uniqueAssetIds = [...new Set(assetIds)].sort();
      if (uniqueAssetIds.length) {
        const ownedAssets = await tx
          .select({ id: assets.id })
          .from(assets)
          .where(
            and(
              eq(assets.workspaceId, capture.workspaceId),
              eq(assets.status, 'active'),
              inArray(assets.id, uniqueAssetIds),
            ),
          )
          .orderBy(assets.id)
          .for('share');
        if (ownedAssets.length !== uniqueAssetIds.length) throw new CaptureAssetNotFoundError();
        await tx.insert(captureAssetReferences).values(
          uniqueAssetIds.map(assetId => ({
            captureId: capture.id,
            workspaceId: capture.workspaceId,
            assetId,
            role: 'content',
            createdAt: capture.createdAt,
          })),
        );
      }
      if (capture.kind === 'link')
        await tx.insert(capturePreviewJobs).values({
          captureId: capture.id,
          workspaceId: capture.workspaceId,
          sourceRevision: capture.revision,
          status: 'pending',
          attempts: 0,
          availableAt: capture.createdAt,
          createdAt: capture.createdAt,
          updatedAt: capture.updatedAt,
        });
      return { receipt, created: true };
    });
  }
  async assetIds(workspaceId: string, captureId: string) {
    return (
      await this.db
        .select({ id: captureAssetReferences.assetId })
        .from(captureAssetReferences)
        .where(
          and(
            eq(captureAssetReferences.workspaceId, workspaceId),
            eq(captureAssetReferences.captureId, captureId),
            eq(captureAssetReferences.role, 'content'),
          ),
        )
        .orderBy(captureAssetReferences.assetId)
    ).map(row => row.id);
  }
  async list(actor: ActorContext, query: CaptureListQuery) {
    const term = `%${query.query.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await this.db
      .select()
      .from(captures)
      .where(
        and(
          eq(captures.workspaceId, actor.workspaceId),
          eq(captures.actorId, actor.userId),
          query.trashed ? isNotNull(captures.trashedAt) : isNull(captures.trashedAt),
          query.kind ? eq(captures.kind, query.kind) : undefined,
          query.source ? eq(captures.source, query.source) : undefined,
          query.query
            ? sql`concat_ws(' ', ${captures.userTitle}, ${captures.previewTitle}, ${captures.note}, ${captures.rawText}) ILIKE ${term}`
            : undefined,
          query.cursor
            ? or(
                lt(captures.createdAt, query.cursor.createdAt),
                and(eq(captures.createdAt, query.cursor.createdAt), lt(captures.id, query.cursor.captureId)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(captures.createdAt), desc(captures.id))
      .limit(query.limit);
    return rows.map(toCapture);
  }
  async update(actor: ActorContext, id: string, baseRevision: number, mutation: CaptureMutation) {
    return this.db.transaction(async tx => {
      await this.lockMember(tx, actor);
      const [row] = await tx
        .update(captures)
        .set({ ...mutation, revision: sql`${captures.revision} + 1` })
        .where(and(ownedCapture(actor, id), eq(captures.revision, baseRevision)))
        .returning();
      if (row) return captureReceipt(toCapture(row), row.createResponse.duplicateUrl);
      const [existing] = await tx.select({ id: captures.id }).from(captures).where(ownedCapture(actor, id)).limit(1);
      if (!existing) throw new CaptureNotFoundError();
      throw new CaptureRevisionConflictError();
    });
  }
}
