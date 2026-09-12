import { parseVersionedDocument, requireSupportedContentSchemaVersion } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { assets, documentAssetReferences, documentTags, documents, tags } from '../../../db/schema';
import {
  ExportContentVersionError,
  ExportSelectionUnavailableError,
  ExportTooLargeError,
  MAX_EXPORT_ASSETS,
  MAX_EXPORT_DOCUMENTS,
  MAX_EXPORT_UNCOMPRESSED_BYTES,
} from '../application/workspace-export-service';
import type { ExportDocument, ExportSelection, WorkspaceExportReader } from '../application/workspace-export-port';

export class DrizzleWorkspaceExportReader implements WorkspaceExportReader {
  constructor(
    private readonly db: DatabaseClient,
    private readonly maximumSnapshotBytes = MAX_EXPORT_UNCOMPRESSED_BYTES,
  ) {}

  async readSnapshot(workspaceId: WorkspaceId, selection: ExportSelection): Promise<readonly ExportDocument[]> {
    return this.db.transaction(
      async transaction => {
        const requestedRows = await transaction
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(
              eq(documents.workspaceId, workspaceId),
              eq(documents.status, 'active'),
              inArray(documents.id, [...selection.documentIds]),
            ),
          );
        if (requestedRows.length !== selection.documentIds.length) throw new ExportSelectionUnavailableError();

        const requestedIds = sql.join(
          selection.documentIds.map(id => sql`${id}::uuid`),
          sql`, `,
        );
        const scopeResult = selection.includeDescendants
          ? await transaction.execute<{ id: string }>(sql`
            with recursive export_scope(id) as (
              select d.id
              from ${documents} d
              where d.workspace_id = ${workspaceId}
                and d.status = 'active'
                and d.id in (${requestedIds})
              union
              select child.id
              from ${documents} child
              inner join export_scope parent on child.parent_id = parent.id
              where child.workspace_id = ${workspaceId}
                and child.status = 'active'
            )
            select id::text as id from export_scope limit ${MAX_EXPORT_DOCUMENTS + 1}
          `)
          : { rows: requestedRows };
        const scopeIds = [...new Set(scopeResult.rows.map(row => row.id as DocumentId))];
        if (scopeIds.length > MAX_EXPORT_DOCUMENTS) {
          throw new ExportTooLargeError(this.maximumSnapshotBytes, `导出页面超过 ${MAX_EXPORT_DOCUMENTS} 个上限。`);
        }

        const sizeResult = await transaction.execute<{ bytes: string }>(sql`
        select (
          coalesce((select sum(octet_length(d.content::text) + octet_length(d.title) + octet_length(d.sort_order) + 96)
            from ${documents} d
            where d.workspace_id = ${workspaceId} and d.status = 'active' and d.id in (${sql.join(
              scopeIds.map(id => sql`${id}::uuid`),
              sql`, `,
            )})), 0)
          + coalesce((select sum(octet_length(t.name) + 48)
            from ${documentTags} dt
            inner join ${documents} d on d.id = dt.document_id
            inner join ${tags} t on t.id = dt.tag_id
            where d.workspace_id = ${workspaceId} and d.status = 'active' and t.workspace_id = ${workspaceId}
              and d.id in (${sql.join(
                scopeIds.map(id => sql`${id}::uuid`),
                sql`, `,
              )})), 0)
          + coalesce((select sum(export_assets.size) from (
            select distinct a.id, a.size
            from ${documentAssetReferences} dar
            inner join ${assets} a on a.id = dar.asset_id and a.workspace_id = dar.workspace_id
            where dar.workspace_id = ${workspaceId} and a.status = 'active'
              and dar.document_id in (${sql.join(
                scopeIds.map(id => sql`${id}::uuid`),
                sql`, `,
              )})
          ) export_assets), 0)
        )::text as bytes
      `);
        const snapshotBytes = Number(sizeResult.rows[0]?.bytes ?? 0);
        if (!Number.isSafeInteger(snapshotBytes) || snapshotBytes > this.maximumSnapshotBytes) {
          throw new ExportTooLargeError(
            this.maximumSnapshotBytes,
            `导出内容超过 ${this.maximumSnapshotBytes} 字节上限。`,
          );
        }

        const assetCountResult = await transaction.execute<{ count: string }>(sql`
        select count(distinct dar.asset_id)::text as count
        from ${documentAssetReferences} dar
        where dar.workspace_id = ${workspaceId}
          and dar.document_id in (${sql.join(
            scopeIds.map(id => sql`${id}::uuid`),
            sql`, `,
          )})
      `);
        if (Number(assetCountResult.rows[0]?.count ?? 0) > MAX_EXPORT_ASSETS) {
          throw new ExportTooLargeError(this.maximumSnapshotBytes, `导出附件超过 ${MAX_EXPORT_ASSETS} 个上限。`);
        }

        const documentRows = await transaction
          .select({
            id: documents.id,
            title: documents.title,
            parentId: documents.parentId,
            sortOrder: documents.sortOrder,
            manualSortOrder: documents.manualSortOrder,
            status: documents.status,
            revision: documents.revision,
            content: documents.content,
            contentSchemaVersion: documents.contentSchemaVersion,
          })
          .from(documents)
          .where(
            and(
              eq(documents.workspaceId, workspaceId),
              eq(documents.status, 'active'),
              inArray(documents.id, scopeIds),
            ),
          )
          .orderBy(asc(documents.id));
        const tagRows = await transaction
          .select({ documentId: documentTags.documentId, name: tags.name })
          .from(documentTags)
          .innerJoin(documents, eq(documents.id, documentTags.documentId))
          .innerJoin(tags, eq(tags.id, documentTags.tagId))
          .where(
            and(
              eq(documents.workspaceId, workspaceId),
              eq(documents.status, 'active'),
              eq(tags.workspaceId, workspaceId),
              inArray(documents.id, scopeIds),
            ),
          )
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
            manualSortOrder: row.manualSortOrder,
            status: row.status,
            revision: row.revision,
            content: parseVersionedDocument(row.content, contentSchemaVersion),
            contentSchemaVersion,
            tags: tagsByDocument.get(row.id) ?? [],
          };
        });
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
