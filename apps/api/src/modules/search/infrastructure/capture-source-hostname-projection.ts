import { CaptureSourceHostnameUpgradeRequiredError } from '../application/search-port';
import { and, asc, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { captures } from '../../../db/schema';
import { captureSourceHostname } from '../../captures/domain/capture-source-url';

const batchSize = 100;

/**
 * Resumable application data migration for rows predating source_hostname.
 * Explicit upgrade across every workspace; each bounded batch commits independently.
 * Nullable projection values are durable progress; invalid URLs use an empty sentinel.
 */
export async function backfillCaptureSourceHostnames(db: DatabaseClient): Promise<void> {
  for (;;) {
    const count = await db.transaction(async tx => {
      const rows = await tx
        .select({ id: captures.id, sourceUrl: captures.sourceUrl })
        .from(captures)
        .where(and(isNotNull(captures.sourceUrl), isNull(captures.sourceHostname)))
        .orderBy(asc(captures.workspaceId), asc(captures.id))
        .limit(batchSize)
        .for('update');
      if (rows.length === 0) return 0;
      const cases = rows.map(
        row => sql`when ${captures.id} = ${row.id}::uuid then ${captureSourceHostname(row.sourceUrl)}`,
      );
      await tx
        .update(captures)
        .set({ sourceHostname: sql`case ${sql.join(cases, sql` `)} end` })
        .where(
          and(
            inArray(
              captures.id,
              rows.map(row => row.id),
            ),
          ),
        );
      return rows.length;
    });
    if (count === 0) return;
  }
}

/** This read uses captures_missing_source_hostname_idx and never repairs data. */
export async function assertCaptureSourceHostnamesReady(db: DatabaseClient): Promise<void> {
  const rows = await db
    .select({ id: captures.id })
    .from(captures)
    .where(and(isNotNull(captures.sourceUrl), isNull(captures.sourceHostname)))
    .limit(1);
  if (rows.length > 0) throw new Error('Capture source hostname upgrade is incomplete; run db:migrate.');
}

/** One successful check per process/client. Normal writers always maintain the projection. */
export class CaptureSourceHostnameReadiness {
  private ready = false;
  private inflight: Promise<void> | undefined;
  constructor(private readonly db: DatabaseClient) {}
  ensure(): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (!this.inflight) {
      this.inflight = assertCaptureSourceHostnamesReady(this.db)
        .then(() => {
          this.ready = true;
        })
        .catch(() => {
          throw new CaptureSourceHostnameUpgradeRequiredError();
        })
        .finally(() => {
          this.inflight = undefined;
        });
    }
    return this.inflight;
  }
}
