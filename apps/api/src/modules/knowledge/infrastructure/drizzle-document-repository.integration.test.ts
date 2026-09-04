import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';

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

afterEach(async () => {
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
});
