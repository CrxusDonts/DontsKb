import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { and, asc, eq, inArray, like } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documents, documentTags, tags } from '../../../db/schema';
import type {
  Tag,
  TagRepository,
} from '../domain/tag-repository';

function toTag(row: typeof tags.$inferSelect): Tag {
  return {
    id: row.id,
    workspaceId: row.workspaceId as WorkspaceId,
    name: row.name,
    normalizedName: row.normalizedName,
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export class DrizzleTagRepository implements TagRepository {
  constructor(private readonly db: DatabaseClient) {}

  async listWorkspaceTags(
    workspaceId: WorkspaceId,
    normalizedPrefix: string,
  ): Promise<readonly Tag[]> {
    const rows = await this.db
      .select()
      .from(tags)
      .where(and(
        eq(tags.workspaceId, workspaceId),
        normalizedPrefix === ''
          ? undefined
          : like(tags.normalizedName, `${escapeLikePattern(normalizedPrefix)}%`),
      ))
      .orderBy(asc(tags.normalizedName), asc(tags.id));
    return rows.map(toTag);
  }

  async listDocumentTags(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
  ): Promise<readonly Tag[] | null> {
    const [document] = await this.db
      .select({ id: documents.id })
      .from(documents)
      .where(and(
        eq(documents.id, documentId),
        eq(documents.workspaceId, workspaceId),
        eq(documents.status, 'active'),
      ));
    if (document === undefined) {
      return null;
    }

    const rows = await this.db
      .select({
        id: tags.id,
        workspaceId: tags.workspaceId,
        name: tags.name,
        normalizedName: tags.normalizedName,
        createdAt: tags.createdAt,
      })
      .from(documentTags)
      .innerJoin(tags, and(
        eq(tags.id, documentTags.tagId),
        eq(tags.workspaceId, workspaceId),
      ))
      .where(eq(documentTags.documentId, documentId))
      .orderBy(asc(tags.normalizedName), asc(tags.id));
    return rows.map(toTag);
  }

  async replaceDocumentTags(
    input: Parameters<TagRepository['replaceDocumentTags']>[0],
  ): Promise<readonly Tag[] | null> {
    return this.db.transaction(async (transaction) => {
      const [document] = await transaction
        .select({ id: documents.id })
        .from(documents)
        .where(and(
          eq(documents.id, input.documentId),
          eq(documents.workspaceId, input.workspaceId),
          eq(documents.status, 'active'),
        ))
        .for('update');
      if (document === undefined) {
        return null;
      }

      let selectedTags: Tag[] = [];
      if (input.tags.length > 0) {
        await transaction
          .insert(tags)
          .values(input.tags.map((tag) => ({
            workspaceId: input.workspaceId,
            name: tag.name,
            normalizedName: tag.normalizedName,
            createdAt: new Date(),
          })))
          .onConflictDoNothing({ target: [tags.workspaceId, tags.normalizedName] });

        const normalizedNames = input.tags.map((tag) => tag.normalizedName);
        const rows = await transaction
          .select()
          .from(tags)
          .where(and(
            eq(tags.workspaceId, input.workspaceId),
            inArray(tags.normalizedName, normalizedNames),
          ));
        const tagsByNormalizedName = new Map(
          rows.map((row) => [row.normalizedName, toTag(row)]),
        );
        selectedTags = input.tags.map((tag) => {
          const selected = tagsByNormalizedName.get(tag.normalizedName);
          if (selected === undefined) {
            throw new Error(`Tag ${tag.normalizedName} was not available after upsert.`);
          }
          return selected;
        });
      }

      await transaction
        .delete(documentTags)
        .where(eq(documentTags.documentId, input.documentId));
      if (selectedTags.length > 0) {
        await transaction.insert(documentTags).values(selectedTags.map((tag) => ({
          documentId: input.documentId,
          tagId: tag.id,
        })));
      }
      return selectedTags;
    });
  }
}
