import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { RevisionConflictError } from '../domain/document';
import { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';

type DatabaseClient = {
  db: never;
  close(): Promise<void>;
};

type InfrastructureModule = {
  createDatabaseClient(databaseUrl: string): DatabaseClient;
  DrizzleDocumentRepository: new (db: never) => DocumentRepository;
};

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const infrastructurePath = './drizzle-document-' + 'repository';
const clientPath = '../../../db/' + 'client';
const [{ DrizzleDocumentRepository }, { createDatabaseClient }] = await Promise.all([
  import(infrastructurePath),
  import(clientPath),
]) as unknown as [InfrastructureModule, InfrastructureModule];

const client = createDatabaseClient(databaseUrl);
const repository = new DrizzleDocumentRepository(client.db);

afterAll(async () => {
  await client.close();
});

describe('DrizzleDocumentRepository', () => {
  it('round-trips JSONB and prevents a stale compare-and-set from overwriting the saved revision', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const createdAt = new Date('2026-09-05T00:00:00.000Z');
    const originalContent = createEmptyDocument('original-block');
    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: originalContent,
      now: createdAt,
    });

    await repository.save(created, null);

    const reloaded = await repository.findById(workspaceId, id);
    if (reloaded === null) {
      throw new Error('Expected inserted document to be found.');
    }
    expect(reloaded.snapshot()).toMatchObject({
      id,
      workspaceId,
      title: 'Original title',
      content: originalContent,
      revision: 1,
      createdAt,
      updatedAt: createdAt,
    });

    const updated = Document.hydrate(created.snapshot());
    const updatedContent = createEmptyDocument('updated-block');
    updated.update({
      title: 'Updated title',
      content: updatedContent,
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00.000Z'),
    });
    await repository.save(updated, 1);

    const stale = Document.hydrate(created.snapshot());
    stale.replaceContent({
      content: createEmptyDocument('stale-block'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:02:00.000Z'),
    });
    await expect(repository.save(stale, 1)).rejects.toThrow(RevisionConflictError);

    const afterStaleSave = await repository.findById(workspaceId, id);
    if (afterStaleSave === null) {
      throw new Error('Expected updated document to remain available.');
    }
    expect(afterStaleSave.snapshot()).toMatchObject({
      title: 'Updated title',
      content: updatedContent,
      revision: 2,
    });
  });

  it('lists only active workspace documents in binary key order and rejects a cross-workspace parent', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const parentId = randomUUID() as DocumentId;
    const childId = randomUUID() as DocumentId;
    const otherWorkspaceParentId = randomUUID() as DocumentId;
    const now = new Date('2026-09-05T01:00:00.000Z');

    await repository.save(Document.create({
      id: parentId,
      workspaceId,
      title: 'Parent',
      content: createEmptyDocument('parent-block'),
      sortOrder: 'aZ',
      now,
    }), null);
    await repository.save(Document.create({
      id: childId,
      workspaceId,
      title: 'Child',
      content: createEmptyDocument('child-block'),
      parentId,
      sortOrder: 'aa',
      now,
    }), null);
    await repository.save(Document.create({
      id: otherWorkspaceParentId,
      workspaceId: otherWorkspaceId,
      title: 'Other workspace parent',
      content: createEmptyDocument('other-parent-block'),
      sortOrder: 'a0',
      now,
    }), null);

    const listed = await repository.listActive(workspaceId);

    expect('aZ' < 'aa').toBe(true);
    expect(listed.map((document) => document.snapshot())).toMatchObject([
      { id: parentId, workspaceId, parentId: null, sortOrder: 'aZ' },
      { id: childId, workspaceId, parentId, sortOrder: 'aa' },
    ]);

    await expect(repository.save(Document.create({
      id: randomUUID() as DocumentId,
      workspaceId,
      title: 'Invalid cross-workspace child',
      content: createEmptyDocument('invalid-child-block'),
      parentId: otherWorkspaceParentId,
      now,
    }), null)).rejects.toThrow();
  });
});
