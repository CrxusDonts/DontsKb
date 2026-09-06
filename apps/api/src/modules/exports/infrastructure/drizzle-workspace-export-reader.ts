import { parseVersionedDocument, requireSupportedContentSchemaVersion } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, asc, eq, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documentTags, documents, tags } from '../../../db/schema';
import { ExportContentVersionError, ExportTooLargeError, MAX_EXPORT_UNCOMPRESSED_BYTES } from '../application/workspace-export-service';
import type { ExportDocument, WorkspaceExportReader } from '../application/workspace-export-port';

export class DrizzleWorkspaceExportReader implements WorkspaceExportReader {
  constructor(
    private readonly db: DatabaseClient,
    private readonly maximumSnapshotBytes = MAX_EXPORT_UNCOMPRESSED_BYTES,
  ) {}

  async readSnapshot(workspaceId: WorkspaceId): Promise<readonly ExportDocument[]> {
    return this.db.transaction(async (transaction) => {
      const sizeResult = await transaction.execute<{ bytes: string }>(sql`
        select (
          coalesce((select sum(octet_length(d.content::text) + octet_length(d.title) + octet_length(d.sort_order) + 96)
            from ${documents} d where d.workspace_id = ${workspaceId}), 0)
          + coalesce((select sum(octet_length(t.name) + 48)
            from ${documentTags} dt
            inner join ${documents} d on d.id = dt.document_id
            inner join ${tags} t on t.id = dt.tag_id
            where d.workspace_id = ${workspaceId} and t.workspace_id = ${workspaceId}), 0)
        )::text as bytes
      `);
      const snapshotBytes = Number(sizeResult.rows[0]?.bytes ?? 0);
      if (!Number.isSafeInteger(snapshotBytes) || snapshotBytes > this.maximumSnapshotBytes) {
        throw new ExportTooLargeError(this.maximumSnapshotBytes);
      }

      const documentRows = await transaction
        .select({
          id: documents.id,
          title: documents.title,
          parentId: documents.parentId,
          sortOrder: documents.sortOrder,
          status: documents.status,
          revision: documents.revision,
          content: documents.content,
          contentSchemaVersion: documents.contentSchemaVersion,
        })
        .from(documents)
        .where(eq(documents.workspaceId, workspaceId))
        .orderBy(asc(documents.id));
      const tagRows = await transaction
        .select({ documentId: documentTags.documentId, name: tags.name })
        .from(documentTags)
        .innerJoin(documents, eq(documents.id, documentTags.documentId))
        .innerJoin(tags, eq(tags.id, documentTags.tagId))
        .where(and(eq(documents.workspaceId, workspaceId), eq(tags.workspaceId, workspaceId)))
        .orderBy(asc(documentTags.documentId), asc(tags.name), asc(tags.id));
      const tagsByDocument = new Map<string, string[]>();
      for (const row of tagRows) {
        const names = tagsByDocument.get(row.documentId) ?? [];
        names.push(row.name);
        tagsByDocument.set(row.documentId, names);
      }

      return documentRows.map((row): ExportDocument => {
        let contentSchemaVersion;
        try {
          contentSchemaVersion = requireSupportedContentSchemaVersion(row.contentSchemaVersion);
        } catch {
          throw new ExportContentVersionError(row.id, row.contentSchemaVersion);
        }
        if (row.status !== 'active' && row.status !== 'trashed') {
          throw new Error(`Document ${row.id} has invalid export status ${row.status}.`);
        }
        return {
          id: row.id as DocumentId,
          title: row.title,
          parentId: row.parentId as DocumentId | null,
          sortOrder: row.sortOrder,
          status: row.status,
          revision: row.revision,
          content: parseVersionedDocument(row.content, contentSchemaVersion),
          contentSchemaVersion,
          tags: tagsByDocument.get(row.id) ?? [],
        };
      });
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }
}
