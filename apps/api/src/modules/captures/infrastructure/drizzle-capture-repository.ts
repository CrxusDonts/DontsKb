import type { ActorContext } from '@dontskb/shared';
import { and, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  assets,
  captureAssetReferences,
  captureDocumentLinks,
  capturePreviewJobs,
  captureEnrichments,
  captures,
  documents,
  workspaceMembers,
} from '../../../db/schema';
import type {
  CaptureListQuery,
  CaptureMutation,
  CaptureOrganization,
  CaptureStore,
} from '../application/capture-ports';
import {
  CAPTURE_SOURCE_REVISION,
  type ParsedPreview,
  type PreviewJob,
  type PreviewJobStore,
} from '../application/capture-preview-ports';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  captureReceipt,
} from '../application/capture-service';
import type { Capture } from '../domain/capture';
import { captureSourceHostname } from '../domain/capture-source-url';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
const membership = (actor: ActorContext) =>
  and(eq(workspaceMembers.workspaceId, actor.workspaceId), eq(workspaceMembers.userId, actor.userId));
const ownedCapture = (actor: ActorContext, id: string) =>
  and(eq(captures.workspaceId, actor.workspaceId), eq(captures.actorId, actor.userId), eq(captures.id, id));
function toCapture(row: typeof captures.$inferSelect): Capture {
  const { requestHash: _hash, createResponse: _receipt, sourceHostname: _sourceHostname, ...capture } = row;
  return {
    ...capture,
    kind: capture.kind as Capture['kind'],
    source: capture.source as Capture['source'],
    previewStatus: capture.previewStatus as Capture['previewStatus'],
  };
}
// Explicit identifiers prevent Drizzle from unqualifying correlated SELECT columns.
const organization = sql<CaptureOrganization>`(select jsonb_build_object(
      'linkedDocumentCount', count(*) filter (where "documents"."status" = 'active'),
      'trashedDocumentCount', count(*) filter (where "documents"."status" = 'trashed'),
      'generatedDocumentCount', count(*) filter (where "documents"."status" = 'active' and "capture_document_links"."generated")) from ${captureDocumentLinks}
      inner join ${documents} on "documents"."id" = "capture_document_links"."document_id"
        and "documents"."workspace_id" = "capture_document_links"."workspace_id"
      where "capture_document_links"."capture_id" = "captures"."id"
        and "capture_document_links"."workspace_id" = "captures"."workspace_id")`.as('organization');
const assetIds = sql<string[]>`array(select "capture_asset_references"."asset_id" from ${captureAssetReferences}
      where "capture_asset_references"."workspace_id" = "captures"."workspace_id"
        and "capture_asset_references"."capture_id" = "captures"."id"
      order by "capture_asset_references"."asset_id")`.as('asset_ids');

const enrichment = sql<import('../application/capture-enrichment-ports').CaptureEnrichmentSummary | null>`(
  select jsonb_build_object('status', "capture_enrichments"."status", 'title', "capture_enrichments"."result"->>'title',
  'summary', "capture_enrichments"."result"->>'summary', 'errorCode', "capture_enrichments"."error_code") from ${captureEnrichments}
  where "capture_enrichments"."capture_id" = "captures"."id" and "capture_enrichments"."workspace_id" = "captures"."workspace_id"
)`.as('enrichment');
const captureListingColumns = { ...getTableColumns(captures), organization, assetIds, enrichment };

export class DrizzleCaptureRepository implements CaptureStore, PreviewJobStore {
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
      .select(captureListingColumns)
      .from(captures)
      .where(and(eq(captures.workspaceId, workspaceId), eq(captures.id, id)))
      .limit(1);
    return row
      ? { ...toCapture(row), organization: row.organization, assetIds: row.assetIds, enrichment: row.enrichment }
      : null;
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
  async create(capture: Capture, requestHash: string, assetIds: readonly string[], sessionId?: string) {
    return this.db.transaction(async tx => {
      // Match document/agent writers and orphan cleanup: workspace first, then
      // membership/owner/capture and asset rows. A committed deleting marker can
      // never gain a reference after cleanup has released the workspace lock.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${capture.workspaceId}, 0))`);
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
        .values({
          ...capture,
          sourceHostname: captureSourceHostname(capture.sourceUrl),
          requestHash,
          createResponse: receipt,
        })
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
          sourceRevision: CAPTURE_SOURCE_REVISION,
          status: 'pending',
          attempts: 0,
          availableAt: capture.createdAt,
          createdAt: capture.createdAt,
          updatedAt: capture.updatedAt,
        });
      if (sessionId)
        await tx.insert(captureEnrichments).values({
          captureId: capture.id,
          workspaceId: capture.workspaceId,
          operationId: capture.clientOperationId,
          sessionId,
          status: 'pending',
          availableAt: capture.createdAt,
          createdAt: capture.createdAt,
          updatedAt: capture.createdAt,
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
    const activeLinks = sql`select 1 from ${captureDocumentLinks}
      inner join ${documents} on ${documents.id} = ${captureDocumentLinks.documentId}
        and ${documents.workspaceId} = ${captureDocumentLinks.workspaceId}
      where ${captureDocumentLinks.captureId} = ${captures.id}
        and ${captureDocumentLinks.workspaceId} = ${captures.workspaceId} and ${documents.status} = 'active'`;
    const rows = await this.db
      .select(captureListingColumns)
      .from(captures)
      .where(
        and(
          eq(captures.workspaceId, actor.workspaceId),
          eq(captures.actorId, actor.userId),
          query.trashed ? isNotNull(captures.trashedAt) : isNull(captures.trashedAt),
          query.unorganized ? sql`not exists (${activeLinks})` : undefined,
          query.organizationState ? eq(captures.organizationState, query.organizationState) : undefined,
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
    return rows.map(row => ({
      ...toCapture(row),
      organization: row.organization,
      assetIds: row.assetIds,
      enrichment: row.enrichment,
    }));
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
  async claimPreviewJobs(owner: string, now: Date, limit: number): Promise<PreviewJob[]> {
    return this.db.transaction(async tx => {
      const rows = await tx
        .select()
        .from(capturePreviewJobs)
        .where(
          or(
            and(eq(capturePreviewJobs.status, 'pending'), lte(capturePreviewJobs.availableAt, now)),
            and(eq(capturePreviewJobs.status, 'processing'), lte(capturePreviewJobs.leaseExpiresAt, now)),
          ),
        )
        .orderBy(capturePreviewJobs.availableAt, capturePreviewJobs.captureId)
        .limit(Math.max(1, Math.min(5, Math.floor(limit) || 1)))
        .for('update', { skipLocked: true });
      const claimed: PreviewJob[] = [];
      for (const job of rows) {
        const [capture] = await tx
          .select()
          .from(captures)
          .where(and(eq(captures.workspaceId, job.workspaceId), eq(captures.id, job.captureId)))
          .for('update');
        const identity = and(
          eq(capturePreviewJobs.captureId, job.captureId),
          eq(capturePreviewJobs.sourceRevision, job.sourceRevision),
        );
        if (!capture || capture.trashedAt || job.sourceRevision !== CAPTURE_SOURCE_REVISION || !capture.sourceUrl) {
          await tx
            .update(capturePreviewJobs)
            .set({
              status: 'failed',
              lastErrorCode: capture?.trashedAt ? 'capture_trashed' : 'stale_source',
              leaseOwner: null,
              leaseExpiresAt: null,
              updatedAt: now,
            })
            .where(identity);
          if (capture?.trashedAt)
            await tx.update(captures).set({ previewStatus: 'unavailable' }).where(eq(captures.id, capture.id));
          continue;
        }
        const leaseExpiresAt = new Date(now.getTime() + 60000);
        await tx
          .update(capturePreviewJobs)
          .set({ status: 'processing', leaseOwner: owner, leaseExpiresAt, attempts: job.attempts + 1, updatedAt: now })
          .where(identity);
        claimed.push({
          captureId: job.captureId,
          workspaceId: job.workspaceId,
          sourceRevision: job.sourceRevision,
          sourceUrl: capture.sourceUrl,
          leaseOwner: owner,
          leaseExpiresAt,
          attempts: job.attempts + 1,
        });
      }
      return claimed;
    });
  }
  async completePreview(job: PreviewJob, preview: ParsedPreview, now: Date): Promise<boolean> {
    return this.finishPreview(job, now, { preview });
  }
  async failPreview(job: PreviewJob, code: string, retryAt: Date | null, now: Date): Promise<boolean> {
    return this.finishPreview(job, now, { code, retryAt });
  }
  private async finishPreview(
    job: PreviewJob,
    now: Date,
    result: { preview: ParsedPreview } | { code: string; retryAt: Date | null },
  ): Promise<boolean> {
    return this.db.transaction(async tx => {
      const identity = and(
        eq(capturePreviewJobs.captureId, job.captureId),
        eq(capturePreviewJobs.workspaceId, job.workspaceId),
        eq(capturePreviewJobs.sourceRevision, job.sourceRevision),
      );
      const [current] = await tx.select().from(capturePreviewJobs).where(identity).for('update');
      if (
        !current ||
        current.status !== 'processing' ||
        current.leaseOwner !== job.leaseOwner ||
        current.attempts !== job.attempts ||
        current.leaseExpiresAt?.getTime() !== job.leaseExpiresAt.getTime() ||
        current.leaseExpiresAt.getTime() <= now.getTime()
      )
        return false;
      const [capture] = await tx
        .select()
        .from(captures)
        .where(and(eq(captures.workspaceId, job.workspaceId), eq(captures.id, job.captureId)))
        .for('update');
      const trashed = Boolean(capture?.trashedAt);
      const valid =
        capture && !trashed && job.sourceRevision === CAPTURE_SOURCE_REVISION && capture.sourceUrl === job.sourceUrl;
      const retryAt = valid && 'retryAt' in result ? result.retryAt : null;
      const completed = valid && 'preview' in result;
      await tx
        .update(capturePreviewJobs)
        .set({
          status: completed ? 'completed' : retryAt ? 'pending' : 'failed',
          leaseOwner: null,
          leaseExpiresAt: null,
          updatedAt: now,
          ...(retryAt ? { availableAt: retryAt } : {}),
          lastErrorCode: !valid
            ? trashed
              ? 'capture_trashed'
              : 'stale_source'
            : 'code' in result
              ? result.code
              : null,
        })
        .where(identity);
      if (completed) {
        // Preview completion does not mutate user fields, source fields, aggregate revision or user timestamps.
        await tx
          .update(captures)
          .set({
            previewTitle: result.preview.title,
            previewDescription: result.preview.description,
            previewSiteName: result.preview.siteName,
            previewStatus: 'ready',
            previewSourceRevision: job.sourceRevision,
          })
          .where(eq(captures.id, job.captureId));
      } else if ((valid && !retryAt) || trashed) {
        await tx.update(captures).set({ previewStatus: 'unavailable' }).where(eq(captures.id, job.captureId));
      }
      return Boolean(valid);
    });
  }
}
