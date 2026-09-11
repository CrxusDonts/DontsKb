import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { parseVersionedDocument, requireSupportedContentSchemaVersion } from '@dontskb/editor';
import { and, desc, eq, lt, or } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient } from '../../../db/client';
import { documentVersions } from '../../../db/schema';
import {
  DocumentVersion,
  type DocumentVersionId,
  type DocumentVersionReason,
  type DocumentVersionSource,
} from '../domain/document-version';
import type { DocumentVersionPage, DocumentVersionRepository } from '../domain/document-version-repository';

const cursorVersionIdSchema = z.uuid();

function toVersion(row: typeof documentVersions.$inferSelect): DocumentVersion {
  const contentSchemaVersion = requireSupportedContentSchemaVersion(row.contentSchemaVersion);
  return DocumentVersion.hydrate({
    ...row,
    id: row.id as DocumentVersionId,
    documentId: row.documentId as DocumentId,
    workspaceId: row.workspaceId as WorkspaceId,
    actorId: row.actorId as never,
    content: parseVersionedDocument(row.content, contentSchemaVersion),
    contentSchemaVersion,
    source: row.source as DocumentVersionSource,
    reason: row.reason as DocumentVersionReason,
  });
}

export function encodeVersionCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

export function decodeVersionCursor(value: string): { createdAt: Date; id: DocumentVersionId } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string')
      return null;
    const createdAt = new Date(parsed[0]);
    const id = cursorVersionIdSchema.safeParse(parsed[1]);
    if (Number.isNaN(createdAt.getTime()) || !id.success) return null;
    return { createdAt, id: id.data as DocumentVersionId };
  } catch {
    return null;
  }
}

export class DrizzleDocumentVersionRepository implements DocumentVersionRepository {
  constructor(private readonly db: DatabaseClient) {}

  async list(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
    options: Parameters<DocumentVersionRepository['list']>[2],
  ): Promise<DocumentVersionPage> {
    const cursorCondition =
      options.cursor === undefined
        ? undefined
        : or(
            lt(documentVersions.createdAt, options.cursor.createdAt),
            and(eq(documentVersions.createdAt, options.cursor.createdAt), lt(documentVersions.id, options.cursor.id)),
          );
    const rows = await this.db
      .select()
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.workspaceId, workspaceId),
          eq(documentVersions.documentId, documentId),
          cursorCondition,
        ),
      )
      .orderBy(desc(documentVersions.createdAt), desc(documentVersions.id))
      .limit(options.limit + 1);
    const hasMore = rows.length > options.limit;
    const selected = hasMore ? rows.slice(0, options.limit) : rows;
    const last = selected.at(-1);
    return {
      items: selected.map(row => toVersion(row).metadata()),
      nextCursor: hasMore && last !== undefined ? encodeVersionCursor(last.createdAt, last.id) : null,
    };
  }

  async findVersion(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
    versionId: DocumentVersionId,
  ): Promise<DocumentVersion | null> {
    const [row] = await this.db
      .select()
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.workspaceId, workspaceId),
          eq(documentVersions.documentId, documentId),
          eq(documentVersions.id, versionId),
        ),
      );
    return row === undefined ? null : toVersion(row);
  }
}
