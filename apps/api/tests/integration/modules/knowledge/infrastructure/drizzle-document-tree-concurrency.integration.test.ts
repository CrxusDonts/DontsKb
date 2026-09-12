import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { user, workspaceMembers, workspaces } from '../../../../../src/db/schema';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import { DocumentTreeCycleError } from '../../../../../src/modules/knowledge/domain/document-tree';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
const clients = [createDatabaseClient(databaseUrl), createDatabaseClient(databaseUrl)];
const services = clients.map(
  ({ db }) => new DocumentService(new DrizzleDocumentRepository(db), new DrizzleDocumentWriteAdapter(db)),
);
afterAll(() => Promise.all(clients.map(client => client.close())));

async function createActor(): Promise<ActorContext> {
  const actor = { userId: randomUUID() as never, workspaceId: randomUUID() as WorkspaceId };
  await clients[0]!.db.insert(user).values({
    id: actor.userId,
    name: 'Concurrency owner',
    email: `concurrency-${actor.userId}@example.test`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await clients[0]!.db.insert(workspaces).values({
    id: actor.workspaceId,
    name: 'Concurrency workspace',
    createdAt: now,
    updatedAt: now,
  });
  await clients[0]!.db.insert(workspaceMembers).values({
    workspaceId: actor.workspaceId,
    userId: actor.userId,
    createdAt: now,
  });
  return actor;
}
const now = new Date('2026-09-05T00:00:00Z');

describe('PostgreSQL atomic document tree writes', () => {
  it('keeps concurrent automatic sibling creation title-sorted without assigning manual ranks', async () => {
    const actor = await createActor();
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        services[index % 2]!.create(actor, {
          id: randomUUID() as DocumentId,
          title: `Concurrent ${index}`,
          content: createEmptyDocument(`block-${index}`),
          now,
        }),
      ),
    );
    expect(created.every(({ manualSortOrder }) => !manualSortOrder)).toBe(true);
    expect(new Set(created.map(({ sortOrder }) => sortOrder))).toEqual(new Set(['a0']));
    expect((await services[0]!.listTree(actor)).map(({ title }) => title)).toEqual([
      'Concurrent 0',
      'Concurrent 1',
      'Concurrent 2',
      'Concurrent 3',
      'Concurrent 4',
      'Concurrent 5',
      'Concurrent 6',
      'Concurrent 7',
    ]);
  });

  it('allows exactly one opposite concurrent move and keeps both documents reachable from a root', async () => {
    const actor = await createActor();
    const a = await services[0]!.create(actor, {
      id: randomUUID() as DocumentId,
      title: 'A',
      content: createEmptyDocument('block-a'),
      now,
    });
    const b = await services[1]!.create(actor, {
      id: randomUUID() as DocumentId,
      title: 'B',
      content: createEmptyDocument('block-b'),
      now,
    });
    const results = await Promise.allSettled([
      services[0]!.move(actor, a.id, { baseRevision: 1, targetParentId: b.id, beforeDocumentId: null, now }),
      services[1]!.move(actor, b.id, { baseRevision: 1, targetParentId: a.id, beforeDocumentId: null, now }),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const failure = results.find(result => result.status === 'rejected');
    expect(failure?.status === 'rejected' && failure.reason).toBeInstanceOf(DocumentTreeCycleError);
    const tree = await services[0]!.listTree(actor);
    expect(tree).toHaveLength(2);
    expect(tree[0]?.parentId).toBeNull();
    expect(tree[1]?.parentId).toBe(tree[0]?.id);
    expect(new Set(tree.map(({ id }) => id))).toEqual(new Set([a.id, b.id]));
  });
});
