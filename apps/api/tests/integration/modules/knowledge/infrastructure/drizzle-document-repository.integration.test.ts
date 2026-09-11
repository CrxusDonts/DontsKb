import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import type { DocumentWritePort } from '../../../../../src/modules/knowledge/application/document-write-port';
import { RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';

type DatabaseClient = {
  db: never;
  close(): Promise<void>;
};

type InfrastructureModule = {
  createDatabaseClient(databaseUrl: string): DatabaseClient;
  DrizzleDocumentRepository: new (db: never) => DocumentRepository;
  DrizzleDocumentWriteAdapter: new (db: never) => DocumentWritePort;
};

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const repositoryPath = '../../../../../src/modules/knowledge/infrastructure/drizzle-document-' + 'repository';
const writerPath = '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-' + 'adapter';
const clientPath = '../../../../../src/db/' + 'client';
const [{ DrizzleDocumentRepository }, { DrizzleDocumentWriteAdapter }, { createDatabaseClient }] = (await Promise.all([
  import(repositoryPath),
  import(writerPath),
  import(clientPath),
])) as unknown as [InfrastructureModule, InfrastructureModule, InfrastructureModule];

const client = createDatabaseClient(databaseUrl);
const repository = new DrizzleDocumentRepository(client.db);
const writer = new DrizzleDocumentWriteAdapter(client.db);

async function persist(document: Document, expectedRevision: number | null): Promise<void> {
  await writer.persist({ document, expectedRevision });
}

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

    await persist(created, null);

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
    await persist(updated, 1);

    const stale = Document.hydrate(created.snapshot());
    stale.replaceContent({
      content: createEmptyDocument('stale-block'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:02:00.000Z'),
    });
    await expect(persist(stale, 1)).rejects.toThrow(RevisionConflictError);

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

    await persist(
      Document.create({
        id: parentId,
        workspaceId,
        title: 'Parent',
        content: createEmptyDocument('parent-block'),
        sortOrder: 'aZ',
        now,
      }),
      null,
    );
    await persist(
      Document.create({
        id: childId,
        workspaceId,
        title: 'Child',
        content: createEmptyDocument('child-block'),
        parentId,
        sortOrder: 'aa',
        now,
      }),
      null,
    );
    await persist(
      Document.create({
        id: otherWorkspaceParentId,
        workspaceId: otherWorkspaceId,
        title: 'Other workspace parent',
        content: createEmptyDocument('other-parent-block'),
        sortOrder: 'a0',
        now,
      }),
      null,
    );

    const listed = await repository.listActive(workspaceId);

    expect('aZ' < 'aa').toBe(true);
    expect(listed.map(document => document.snapshot())).toMatchObject([
      { id: parentId, workspaceId, parentId: null, sortOrder: 'aZ' },
      { id: childId, workspaceId, parentId, sortOrder: 'aa' },
    ]);

    await expect(
      persist(
        Document.create({
          id: randomUUID() as DocumentId,
          workspaceId,
          title: 'Invalid cross-workspace child',
          content: createEmptyDocument('invalid-child-block'),
          parentId: otherWorkspaceParentId,
          now,
        }),
        null,
      ),
    ).rejects.toThrow();
  });
});
