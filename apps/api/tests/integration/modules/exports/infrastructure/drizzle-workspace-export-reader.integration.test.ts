import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { documentTags, documents, tags, workspaces } from '../../../../../src/db/schema';
import { DrizzleWorkspaceExportReader } from '../../../../../src/modules/exports/infrastructure/drizzle-workspace-export-reader';
import {
  ExportSelectionUnavailableError,
  ExportTooLargeError,
} from '../../../../../src/modules/exports/application/workspace-export-service';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';

const databaseUrl = requireIntegrationDatabaseUrl();
const client = createDatabaseClient(databaseUrl);
const reader = new DrizzleWorkspaceExportReader(client.db);

const ownedWorkspaceIds: string[] = [];
afterAll(async () => {
  try {
    if (ownedWorkspaceIds.length) {
      await client.db
        .update(documents)
        .set({ parentId: null })
        .where(inArray(documents.workspaceId, ownedWorkspaceIds));
      await client.db.delete(documents).where(inArray(documents.workspaceId, ownedWorkspaceIds));
      await client.db.delete(tags).where(inArray(tags.workspaceId, ownedWorkspaceIds));
      await client.db.delete(workspaces).where(inArray(workspaces.id, ownedWorkspaceIds));
    }
  } finally {
    await client.close();
  }
});

describe('DrizzleWorkspaceExportReader', () => {
  it('expands only active same-workspace descendants and excludes unrelated, trashed, and future-version bodies', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    ownedWorkspaceIds.push(workspaceId);
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    ownedWorkspaceIds.push(otherWorkspaceId);
    const parentId = randomUUID() as DocumentId;
    const childId = randomUUID() as DocumentId;
    const foreignId = randomUUID() as DocumentId;
    const trashedId = randomUUID() as DocumentId;
    const unrelatedId = randomUUID() as DocumentId;
    const tagId = randomUUID();
    const foreignTagId = randomUUID();
    const now = new Date('2026-09-07T00:00:00.000Z');
    await client.db.insert(workspaces).values([
      { id: workspaceId, name: 'Export', createdAt: now, updatedAt: now },
      { id: otherWorkspaceId, name: 'Private', createdAt: now, updatedAt: now },
    ]);
    await client.db.insert(documents).values([
      {
        id: parentId,
        workspaceId,
        title: 'Parent',
        sortOrder: 'a0',
        content: createEmptyDocument('parent'),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        revision: 2,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: childId,
        workspaceId,
        parentId,
        title: 'Child',
        sortOrder: 'a1',
        content: createEmptyDocument('child'),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        revision: 3,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: trashedId,
        workspaceId,
        parentId,
        title: 'Trashed',
        sortOrder: 'a2',
        content: createEmptyDocument('trashed'),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        revision: 1,
        status: 'trashed',
        trashedAt: now,
        trashBatchId: randomUUID(),
        createdAt: now,
        updatedAt: now,
      },
      {
        id: unrelatedId,
        workspaceId,
        title: 'Unrelated secret',
        content: { secret: 'x'.repeat(64 * 1024) } as never,
        contentSchemaVersion: 99,
        revision: 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: foreignId,
        workspaceId: otherWorkspaceId,
        title: 'Foreign',
        content: createEmptyDocument('foreign'),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        revision: 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await client.db
      .insert(tags)
      .values({ id: tagId, workspaceId, name: '中文标签', normalizedName: '中文标签', createdAt: now });
    await client.db.insert(tags).values({
      id: foreignTagId,
      workspaceId: otherWorkspaceId,
      name: 'foreign-secret',
      normalizedName: 'foreign-secret',
      createdAt: now,
    });
    await client.db.insert(documentTags).values([
      { documentId: childId, tagId },
      { documentId: unrelatedId, tagId: foreignTagId },
    ]);

    const descendantSnapshot = await reader.readSnapshot(workspaceId, {
      documentIds: [parentId],
      includeDescendants: true,
    });
    expect(descendantSnapshot).toHaveLength(2);
    expect(descendantSnapshot).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: parentId,
          parentId: null,
          status: 'active',
          revision: 2,
          sortOrder: 'a0',
          tags: [],
        }),
        expect.objectContaining({
          id: childId,
          parentId,
          status: 'active',
          revision: 3,
          sortOrder: 'a1',
          tags: ['中文标签'],
        }),
      ]),
    );
    await expect(
      reader.readSnapshot(workspaceId, { documentIds: [parentId], includeDescendants: false }),
    ).resolves.toEqual([expect.objectContaining({ id: parentId })]);
    await expect(
      reader.readSnapshot(workspaceId, { documentIds: [parentId, childId], includeDescendants: true }),
    ).resolves.toHaveLength(2);
    for (const unavailableId of [randomUUID() as DocumentId, foreignId, trashedId]) {
      await expect(
        reader.readSnapshot(workspaceId, { documentIds: [unavailableId], includeDescendants: true }),
      ).rejects.toBeInstanceOf(ExportSelectionUnavailableError);
    }
  });

  it('bounds the serialized JSON payload before hydrating highly compressible document rows', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    ownedWorkspaceIds.push(workspaceId);
    const documentId = randomUUID() as DocumentId;
    const now = new Date('2026-09-07T00:00:00.000Z');
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Bounded export', createdAt: now, updatedAt: now });
    await client.db.insert(documents).values({
      id: documentId,
      workspaceId,
      title: 'Compressible',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'large-paragraph' },
            content: [{ type: 'text', text: 'x'.repeat(32 * 1024) }],
          },
        ],
      },
      revision: 1,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    await expect(
      new DrizzleWorkspaceExportReader(client.db, 16 * 1024).readSnapshot(workspaceId, {
        documentIds: [documentId],
        includeDescendants: false,
      }),
    ).rejects.toBeInstanceOf(ExportTooLargeError);
  });

  it('accepts exactly 100 explicit pages and rejects a descendant expansion to 101 without loading bodies', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    ownedWorkspaceIds.push(workspaceId);
    const ids = Array.from({ length: 101 }, () => randomUUID() as DocumentId);
    const now = new Date('2026-09-08T00:00:00.000Z');
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Count bounds', createdAt: now, updatedAt: now });
    await client.db.insert(documents).values(
      ids.map((id, index) => ({
        id,
        workspaceId,
        parentId: index === 0 ? null : ids[index - 1]!,
        title: `Page ${index}`,
        sortOrder: `a${String(index).padStart(3, '0')}`,
        content: createEmptyDocument(`page-${index}`),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        revision: 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })),
    );

    await expect(
      reader.readSnapshot(workspaceId, { documentIds: ids.slice(0, 100), includeDescendants: false }),
    ).resolves.toHaveLength(100);
    await expect(
      reader.readSnapshot(workspaceId, { documentIds: [ids[0]!], includeDescendants: true }),
    ).rejects.toBeInstanceOf(ExportTooLargeError);
  });
});
