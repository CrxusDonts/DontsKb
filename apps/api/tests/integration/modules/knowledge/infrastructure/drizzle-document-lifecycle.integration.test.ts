import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  documentAssetReferences,
  documentTags,
  documentVersions,
  documents,
  tags,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import { InvalidTagNameError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import type { DocumentWrite } from '../../../../../src/modules/knowledge/application/document-write-port';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { DrizzleTagRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-tag-repository';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');

const client = createDatabaseClient(databaseUrl);
const repository = new DrizzleDocumentRepository(client.db);
const writer = new DrizzleDocumentWriteAdapter(client.db);
const service = new DocumentService(repository, writer);
const tagRepository = new DrizzleTagRepository(client.db);

afterAll(async () => client.close());

function prepareWrite(document: Document, actorId: UserId, tagsToWrite?: readonly string[]): DocumentWrite {
  return {
    document,
    expectedRevision: null,
    ...(tagsToWrite === undefined ? {} : { tags: tagsToWrite }),
    history: { actorId, source: 'web', reason: 'initial', now: document.snapshot().createdAt },
  };
}

function attachmentContent(assetId: string): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'attachment',
        attrs: { blockId: 'attachment-block', assetId, filename: 'kept.pdf', mimeType: 'application/pdf', size: 4 },
      },
    ],
  };
}

describe('Drizzle document lifecycle', () => {
  it('restores only the selected trash batch while preserving content, history, tags, and asset references', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const rootId = randomUUID() as DocumentId;
    const childId = randomUUID() as DocumentId;
    const oldTrashId = randomUUID() as DocumentId;
    const assetId = randomUUID();
    const actor = { workspaceId, userId };
    const createdAt = new Date('2026-09-07T04:00:00.000Z');
    await client.db.insert(user).values({
      id: userId,
      name: 'Lifecycle owner',
      email: `lifecycle-${userId}@example.test`,
      emailVerified: true,
      createdAt,
      updatedAt: createdAt,
    });
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Lifecycle workspace', createdAt, updatedAt: createdAt });
    await client.db.insert(assets).values({
      id: assetId,
      workspaceId,
      uploadedBy: userId,
      filename: 'kept.pdf',
      mimeType: 'application/pdf',
      size: 4,
      sha256: 'a'.repeat(64),
      storageKey: `workspaces/${workspaceId}/assets/2026/09/07/${assetId}/original.pdf`,
      status: 'active',
      createdAt,
    });

    const root = Document.create({
      id: rootId,
      workspaceId,
      title: 'Root',
      content: createEmptyDocument('root-block'),
      now: createdAt,
    });
    const child = Document.create({
      id: childId,
      workspaceId,
      title: 'Child',
      content: attachmentContent(assetId),
      parentId: rootId,
      now: createdAt,
    });
    const oldTrash = Document.create({
      id: oldTrashId,
      workspaceId,
      title: 'Old trash',
      content: createEmptyDocument('old-trash-block'),
      parentId: childId,
      now: createdAt,
    });
    await writer.persist(prepareWrite(root, userId));
    const childWrite = prepareWrite(child, userId, ['Architecture', '  architecture  ', 'Reference']);
    await writer.persist(childWrite);
    await writer.persist(prepareWrite(oldTrash, userId));

    await service.trash(actor, oldTrashId, { baseRevision: 1, now: new Date('2026-09-07T04:01:00.000Z') });
    await service.trash(actor, rootId, { baseRevision: 1, now: new Date('2026-09-07T04:02:00.000Z') });
    await expect(repository.findById(workspaceId, childId)).resolves.toBeNull();
    await expect(tagRepository.listDocumentTags(workspaceId, childId)).resolves.toBeNull();

    const [rootTrashed, childTrashed, independentlyTrashed] = await Promise.all(
      [rootId, childId, oldTrashId].map(async id => {
        const [row] = await client.db.select().from(documents).where(eq(documents.id, id));
        return row!;
      }),
    );
    if (rootTrashed === undefined || childTrashed === undefined || independentlyTrashed === undefined) {
      throw new Error('Expected every lifecycle document to remain stored after trashing.');
    }
    expect(rootTrashed.trashBatchId).toBe(childTrashed.trashBatchId);
    expect(independentlyTrashed.trashBatchId).not.toBe(rootTrashed.trashBatchId);

    await service.restoreFromTrash(actor, rootId, { baseRevision: 2, now: new Date('2026-09-07T04:03:00.000Z') });

    await expect(repository.findById(workspaceId, childId)).resolves.toMatchObject({ snapshot: expect.any(Function) });
    expect((await repository.findById(workspaceId, childId))!.snapshot()).toMatchObject({
      status: 'active',
      revision: 3,
      parentId: rootId,
      content: attachmentContent(assetId),
    });
    expect((await repository.listTrashed(workspaceId)).map(document => document.snapshot().id)).toEqual([oldTrashId]);
    await expect(
      client.db
        .select({ name: tags.name })
        .from(documentTags)
        .innerJoin(tags, eq(tags.id, documentTags.tagId))
        .where(eq(documentTags.documentId, childId)),
    ).resolves.toEqual(expect.arrayContaining([{ name: 'Architecture' }, { name: 'Reference' }]));
    await expect(
      client.db
        .select()
        .from(documentAssetReferences)
        .where(
          and(eq(documentAssetReferences.workspaceId, workspaceId), eq(documentAssetReferences.documentId, childId)),
        ),
    ).resolves.toHaveLength(1);
    await expect(
      client.db
        .select()
        .from(documentVersions)
        .where(and(eq(documentVersions.workspaceId, workspaceId), eq(documentVersions.documentId, childId))),
    ).resolves.toHaveLength(1);

    await client.db.delete(documents).where(eq(documents.workspaceId, workspaceId));
    await client.db.delete(assets).where(eq(assets.workspaceId, workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    await client.db.delete(user).where(eq(user.id, userId));
  });

  it('rolls back every document and tag when a later batch write has an invalid tag', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const createdAt = new Date('2026-09-07T05:00:00.000Z');
    await client.db.insert(user).values({
      id: userId,
      name: 'Batch owner',
      email: `batch-${userId}@example.test`,
      emailVerified: true,
      createdAt,
      updatedAt: createdAt,
    });
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Batch workspace', createdAt, updatedAt: createdAt });
    const first = Document.create({
      id: randomUUID() as DocumentId,
      workspaceId,
      title: 'First',
      content: createEmptyDocument('first-block'),
      now: createdAt,
    });
    const second = Document.create({
      id: randomUUID() as DocumentId,
      workspaceId,
      title: 'Second',
      content: createEmptyDocument('second-block'),
      now: createdAt,
    });

    await expect(
      writer.mutateTree(workspaceId, () => ({
        document: first.snapshot(),
        writes: [prepareWrite(first, userId, ['Committed only together']), prepareWrite(second, userId, ['   '])],
      })),
    ).rejects.toBeInstanceOf(InvalidTagNameError);

    await expect(client.db.select().from(documents).where(eq(documents.workspaceId, workspaceId))).resolves.toEqual([]);
    await expect(client.db.select().from(tags).where(eq(tags.workspaceId, workspaceId))).resolves.toEqual([]);
    await client.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    await client.db.delete(user).where(eq(user.id, userId));
  });
});
