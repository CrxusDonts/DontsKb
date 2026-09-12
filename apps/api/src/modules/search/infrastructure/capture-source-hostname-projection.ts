import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { captures } from '../../../db/schema';
import { captureSourceHostname } from '../../captures/domain/capture-source-url';

const batchSize = 100;

/**
 * Resumable application data migration for rows predating source_hostname.
 * Scoped to the searched workspace; each bounded batch commits independently.
 * Row locks make parallel first searches wait for the same derived values rather
 * than returning incomplete hostname results. No network or authoritative writes.
 */
export async function backfillCaptureSourceHostnames(db: DatabaseClient, workspaceId: string): Promise<void> {
  for (;;) {
    const count = await db.transaction(async tx => {
      const rows = await tx
        .select({ id: captures.id, sourceUrl: captures.sourceUrl })
        .from(captures)
        .where(
          and(eq(captures.workspaceId, workspaceId), isNotNull(captures.sourceUrl), isNull(captures.sourceHostname)),
        )
        .orderBy(asc(captures.id))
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
            eq(captures.workspaceId, workspaceId),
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
