import type { ActorContext } from '@dontskb/shared';
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { captureEnrichments, captures, workspaceMembers } from '../../../db/schema';
import {
  type CaptureEnrichmentJob,
  type CaptureEnrichmentPatch,
  CaptureEnrichmentStore,
} from '../application/capture-enrichment-ports';
import {
  CaptureAccessDeniedError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
} from '../application/capture-service';
const active = ['pending', 'extracting', 'summarizing'] as const;
const owned = (actor: ActorContext, id: string) =>
  and(eq(captures.id, id), eq(captures.workspaceId, actor.workspaceId), eq(captures.actorId, actor.userId));
type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
export class DrizzleCaptureEnrichmentStore extends CaptureEnrichmentStore {
  constructor(private readonly db: DatabaseClient) {
    super();
  }
  private async member(db: DatabaseClient | Transaction, actor: ActorContext) {
    const rows = await db
      .select({ id: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, actor.workspaceId), eq(workspaceMembers.userId, actor.userId)));
    if (!rows.length) throw new CaptureAccessDeniedError();
  }
  async get(actor: ActorContext, id: string) {
    await this.member(this.db, actor);
    const [row] = await this.db
      .select({ id: captures.id, enrichment: captureEnrichments })
      .from(captures)
      .leftJoin(captureEnrichments, eq(captureEnrichments.captureId, captures.id))
      .where(owned(actor, id));
    if (!row) throw new CaptureNotFoundError();
    const item = row.enrichment;
    return item
      ? {
          status: item.status,
          title: item.result?.title ?? null,
          summary: item.result?.summary ?? null,
          body: item.body,
          result: item.result,
          errorCode: item.errorCode,
          updatedAt: item.updatedAt.toISOString(),
        }
      : null;
  }
  async retry(actor: ActorContext, id: string, sessionId: string, operationId: string, now: Date) {
    await this.db.transaction(async tx => {
      await this.member(tx, actor);
      const [capture] = await tx.select().from(captures).where(owned(actor, id)).for('update');
      if (!capture || capture.trashedAt) throw new CaptureNotFoundError();
      const [previous] = await tx
        .select()
        .from(captureEnrichments)
        .where(eq(captureEnrichments.captureId, id))
        .for('update');
      if (previous?.operationId === operationId) return;
      if (previous && previous.status !== 'unavailable') throw new CaptureOperationConflictError();
      if (previous) {
        await tx
          .update(captureEnrichments)
          .set({
            operationId,
            sessionId,
            status: 'pending',
            errorCode: null,
            leaseOwner: null,
            leaseExpiresAt: null,
            availableAt: now,
            updatedAt: now,
          })
          .where(eq(captureEnrichments.captureId, id));
      } else
        await tx.insert(captureEnrichments).values({
          captureId: id,
          workspaceId: actor.workspaceId,
          operationId,
          sessionId,
          status: 'pending',
          availableAt: now,
          createdAt: now,
          updatedAt: now,
        });
    });
  }
  async claim(owner: string, now: Date, limit: number): Promise<CaptureEnrichmentJob[]> {
    return this.db.transaction(async tx => {
      // Admission must be shared across workers; asynchronous Agent runs outlive each claim.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('capture_enrichment_admission', 0))`);
      const processing = inArray(captureEnrichments.status, ['extracting', 'summarizing']);
      const [reserved] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(captureEnrichments)
        .where(
          or(processing, and(eq(captureEnrichments.status, 'pending'), gt(captureEnrichments.leaseExpiresAt, now))),
        );
      let capacity = Math.max(0, 3 - Number(reserved?.count ?? 0));
      const rows = await tx
        .select({ job: captureEnrichments, capture: captures })
        .from(captureEnrichments)
        .innerJoin(captures, eq(captures.id, captureEnrichments.captureId))
        .where(
          and(
            inArray(captureEnrichments.status, [...active]),
            lte(captureEnrichments.availableAt, now),
            or(isNull(captureEnrichments.leaseExpiresAt), lte(captureEnrichments.leaseExpiresAt, now)),
            or(isNull(captures.trashedAt), processing),
            capacity === 0 ? processing : undefined,
          ),
        )
        .orderBy(
          sql`case when ${captureEnrichments.status} = 'pending' then 1 else 0 end`,
          asc(captureEnrichments.availableAt),
          asc(captureEnrichments.captureId),
        )
        .limit(limit)
        .for('update', { of: captureEnrichments, skipLocked: true });
      const leaseExpiresAt = new Date(now.getTime() + 60000);
      const jobs: CaptureEnrichmentJob[] = [];
      for (const { job, capture } of rows) {
        if (job.status === 'pending') {
          if (capacity === 0) continue;
          capacity -= 1;
        }
        await tx
          .update(captureEnrichments)
          .set({ leaseOwner: owner, leaseExpiresAt })
          .where(eq(captureEnrichments.captureId, job.captureId));
        jobs.push({
          ...job,
          rawText: capture.rawText,
          sourceUrl: capture.sourceUrl,
          kind: capture.kind as CaptureEnrichmentJob['kind'],
          actorId: capture.actorId,
          trashed: !!capture.trashedAt,
          leaseOwner: owner,
          leaseExpiresAt,
        });
      }
      return jobs;
    });
  }
  async update(job: CaptureEnrichmentJob, patch: CaptureEnrichmentPatch, now: Date, releaseAt?: Date | null) {
    return this.updateAccepted(job, patch, now, releaseAt, false);
  }
  async stopTrashed(job: CaptureEnrichmentJob, now: Date) {
    return this.updateAccepted(job, { status: 'unavailable', errorCode: 'capture_trashed' }, now, null, true);
  }
  private async updateAccepted(
    job: CaptureEnrichmentJob,
    patch: CaptureEnrichmentPatch,
    now: Date,
    releaseAt: Date | null | undefined,
    stoppingTrashed: boolean,
  ) {
    return this.db.transaction(async tx => {
      // Same lock order as retry and user edits: capture first, processing row second.
      const [capture] = await tx
        .select({ id: captures.id, trashedAt: captures.trashedAt })
        .from(captures)
        .where(
          and(
            eq(captures.id, job.captureId),
            eq(captures.workspaceId, job.workspaceId),
            eq(captures.actorId, job.actorId),
          ),
        )
        .for('update');
      if (!capture || (stoppingTrashed ? !capture.trashedAt : !!capture.trashedAt)) return false;
      const rows = await tx
        .update(captureEnrichments)
        .set({
          ...patch,
          updatedAt: now,
          ...(releaseAt !== undefined
            ? { leaseOwner: null, leaseExpiresAt: null, ...(releaseAt ? { availableAt: releaseAt } : {}) }
            : {}),
        })
        .where(
          and(
            eq(captureEnrichments.captureId, job.captureId),
            eq(captureEnrichments.workspaceId, job.workspaceId),
            eq(captureEnrichments.operationId, job.operationId),
            eq(captureEnrichments.leaseOwner, job.leaseOwner),
            eq(captureEnrichments.leaseExpiresAt, job.leaseExpiresAt),
            gt(captureEnrichments.leaseExpiresAt, now),
            inArray(captureEnrichments.status, [...active]),
          ),
        )
        .returning({ id: captureEnrichments.captureId });
      return rows.length > 0;
    });
  }
}
