import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { workspaces } from '../../../../../src/db/schema';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { DrizzleTagRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-tag-repository';
import { expectPostgresConstraintViolation } from '../../../../support/postgres-constraint';

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const client = createDatabaseClient(databaseUrl);
const documents = new DrizzleDocumentRepository(client.db);
const documentWriter = new DrizzleDocumentWriteAdapter(client.db);
const tags = new DrizzleTagRepository(client.db);

afterAll(async () => {
  await client.close();
});

async function seedWorkspace(workspaceId: WorkspaceId, name: string): Promise<void> {
  const now = new Date('2026-09-05T02:00:00.000Z');
  await client.db.insert(workspaces).values({ id: workspaceId, name, createdAt: now, updatedAt: now });
}

async function seedDocument(workspaceId: WorkspaceId, documentId: DocumentId): Promise<Document> {
  const document = Document.create({
    id: documentId,
    workspaceId,
    title: 'Tagged document',
    content: createEmptyDocument('tagged-block'),
    now: new Date('2026-09-05T02:01:00.000Z'),
  });
  await documentWriter.persist({ document, expectedRevision: null });
  return document;
}

describe('DrizzleTagRepository', () => {
  it('upserts workspace tags, preserves their first display names, and replaces document associations', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const documentId = randomUUID() as DocumentId;
    await seedWorkspace(workspaceId, 'Tag workspace');
    await seedDocument(workspaceId, documentId);

    const first = await tags.replaceDocumentTags({
      workspaceId,
      documentId,
      tags: [
        { name: 'TypeScript', normalizedName: 'typescript' },
        { name: 'Knowledge', normalizedName: 'knowledge' },
      ],
    });
    expect(first).toEqual([
      expect.objectContaining({ workspaceId, name: 'TypeScript', normalizedName: 'typescript' }),
      expect.objectContaining({ workspaceId, name: 'Knowledge', normalizedName: 'knowledge' }),
    ]);

    await expect(
      tags.replaceDocumentTags({
        workspaceId,
        documentId,
        tags: [{ name: 'TYPESCRIPT', normalizedName: 'typescript' }],
      }),
    ).resolves.toEqual([expect.objectContaining({ workspaceId, name: 'TypeScript', normalizedName: 'typescript' })]);
    await expect(tags.listDocumentTags(workspaceId, documentId)).resolves.toEqual([
      expect.objectContaining({ name: 'TypeScript', normalizedName: 'typescript' }),
    ]);
    await expect(tags.listWorkspaceTags(workspaceId, 'know')).resolves.toEqual([
      expect.objectContaining({ name: 'Knowledge', normalizedName: 'knowledge' }),
    ]);
  });

  it('returns no document result across workspace boundaries and leaves associations unchanged', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const documentId = randomUUID() as DocumentId;
    await seedWorkspace(workspaceId, 'Owner workspace');
    await seedWorkspace(otherWorkspaceId, 'Other workspace');
    await seedDocument(workspaceId, documentId);
    await tags.replaceDocumentTags({
      workspaceId,
      documentId,
      tags: [{ name: 'Private', normalizedName: 'private' }],
    });

    await expect(tags.listDocumentTags(otherWorkspaceId, documentId)).resolves.toBeNull();
    await expect(
      tags.replaceDocumentTags({
        workspaceId: otherWorkspaceId,
        documentId,
        tags: [{ name: 'Leaked', normalizedName: 'leaked' }],
      }),
    ).resolves.toBeNull();
    await expect(tags.listDocumentTags(workspaceId, documentId)).resolves.toEqual([
      expect.objectContaining({ name: 'Private' }),
    ]);
    await expect(tags.listWorkspaceTags(otherWorkspaceId, '')).resolves.toEqual([]);
  });

  it('rolls back the association delete when replacement insertion fails', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const documentId = randomUUID() as DocumentId;
    await seedWorkspace(workspaceId, 'Rollback workspace');
    await seedDocument(workspaceId, documentId);
    await tags.replaceDocumentTags({
      workspaceId,
      documentId,
      tags: [{ name: 'Original', normalizedName: 'original' }],
    });
    const duplicate = { name: 'Duplicate', normalizedName: 'duplicate' };

    await expectPostgresConstraintViolation(
      tags.replaceDocumentTags({
        workspaceId,
        documentId,
        tags: [duplicate, duplicate],
      }),
      'document_tags_document_id_tag_id_pk',
    );

    await expect(tags.listDocumentTags(workspaceId, documentId)).resolves.toEqual([
      expect.objectContaining({ name: 'Original', normalizedName: 'original' }),
    ]);
  });

  it('does not mutate the tagged document revision or canonical content', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const documentId = randomUUID() as DocumentId;
    await seedWorkspace(workspaceId, 'Independent aggregate workspace');
    const before = (await seedDocument(workspaceId, documentId)).snapshot();

    await tags.replaceDocumentTags({
      workspaceId,
      documentId,
      tags: [{ name: 'Independent', normalizedName: 'independent' }],
    });

    await expect(documents.findById(workspaceId, documentId)).resolves.toMatchObject({
      snapshot: expect.any(Function),
    });
    expect((await documents.findById(workspaceId, documentId))?.snapshot()).toEqual(before);
  });
});
